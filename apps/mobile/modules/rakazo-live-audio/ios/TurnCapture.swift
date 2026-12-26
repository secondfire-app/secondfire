import AVFoundation
import Speech

/// Separate from the live player. Only local detector events and local text cross the bridge.
final class TurnCapture {
  private let queue = DispatchQueue(label: "secondfire.turn-capture")
  private var active: Session?

  func start(_ id: String, locale: String, send: @escaping ([String: Any]) -> Void) {
    queue.async {
      self.active?.stop()
      self.active = nil
      guard #available(iOS 26, *),
        let session = Session(id: id, locale: locale, queue: self.queue, send: send)
      else {
        send(["id": id, "kind": "lost"])
        return
      }
      self.active = session
      session.start()
    }
  }

  func recognize(_ id: String) {
    queue.async { if self.active?.id == id { self.active?.recognize() } }
  }

  func stop(_ id: String? = nil) {
    queue.async {
      guard id == nil || self.active?.id == id else { return }
      self.active?.stop()
      self.active = nil
    }
  }

  private final class Session {
    let id: String
    private let queue: DispatchQueue
    private let send: ([String: Any]) -> Void
    private let engine = AVAudioEngine()
    private let recognizer: SFSpeechRecognizer
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var recognition: SFSpeechRecognitionTask?
    private var detection: Task<Void, Never>?
    private var observers: [NSObjectProtocol] = []
    private var buffered: [AVAudioPCMBuffer] = []
    private var bufferedFrames = 0
    private var stopped = false
    private var tapped = false
    private let route: String

    private static func safeRoute() -> String? {
      let session = AVAudioSession.sharedInstance()
      let route = session.currentRoute
      guard session.category == .playAndRecord, session.recordPermission == .granted,
        SFSpeechRecognizer.authorizationStatus() == .authorized,
        route.inputs.count == 1, route.outputs.count == 1
      else { return nil }
      switch (route.inputs[0].portType, route.outputs[0].portType) {
      case (.builtInMic, .builtInSpeaker): return "speaker"
      case (.headsetMic, .headphones), (.builtInMic, .headphones): return "headphones"
      default: return nil
      }
    }

    init?(id: String, locale: String, queue: DispatchQueue, send: @escaping ([String: Any]) -> Void)
    {
      guard let route = Self.safeRoute(),
        let recognizer = SFSpeechRecognizer(locale: Locale(identifier: locale)),
        recognizer.isAvailable, recognizer.supportsOnDeviceRecognition
      else { return nil }
      self.id = id
      self.queue = queue
      self.send = send
      self.route = route
      self.recognizer = recognizer
    }

    private var safe: Bool {
      let input = engine.inputNode
      return !stopped && Self.safeRoute() == route && input.isVoiceProcessingEnabled
        && !input.isVoiceProcessingBypassed
    }

    @available(iOS 26, *)
    func start() {
      do {
        let detector = SpeechDetector(
          detectionOptions: .init(sensitivityLevel: .low), reportResults: true)
        let input = engine.inputNode
        try input.setVoiceProcessingEnabled(true)
        guard safe, let format = detector.availableCompatibleAudioFormats.first,
          let converter = AVAudioConverter(from: input.outputFormat(forBus: 0), to: format)
        else { return lost() }
        for name in [
          AVAudioSession.routeChangeNotification, AVAudioSession.interruptionNotification,
          AVAudioSession.mediaServicesWereLostNotification,
          AVAudioSession.mediaServicesWereResetNotification,
          NSNotification.Name.AVAudioEngineConfigurationChange,
        ] {
          let object = name == .AVAudioEngineConfigurationChange ? engine : nil
          observers.append(
            NotificationCenter.default.addObserver(forName: name, object: object, queue: nil) {
              [weak self] _ in self?.invalidate()
            })
        }
        let (stream, continuation) = AsyncStream<AnalyzerInput>.makeStream(
          bufferingPolicy: .bufferingNewest(32))
        detection = Task { [weak self] in
          let analyzer = SpeechAnalyzer(modules: [detector])
          defer { continuation.finish() }
          do {
            try await analyzer.start(inputSequence: stream)
            for try await result in detector.results where result.speechDetected {
              self?.detected()
              break
            }
          } catch { self?.invalidate() }
          await analyzer.cancelAndFinishNow()
        }
        send(["id": id, "kind": "ready", "route": route, "echoCancelled": true])
        input.installTap(onBus: 0, bufferSize: 1024, format: converter.inputFormat) {
          [weak self] buffer, _ in
          let capacity = ceil(
            Double(buffer.frameLength) * format.sampleRate / buffer.format.sampleRate)
          guard
            let pcm = AVAudioPCMBuffer(
              pcmFormat: format, frameCapacity: AVAudioFrameCount(capacity))
          else { return }
          var supplied = false
          let status = converter.convert(to: pcm, error: nil) { _, flag in
            flag.pointee = supplied ? .noDataNow : .haveData
            if supplied { return nil }
            supplied = true
            return buffer
          }
          guard status != .error, pcm.frameLength > 0 else { return }
          self?.accept(pcm, continuation)
        }
        tapped = true
        guard safe else { return lost() }
        try engine.start()
      } catch { lost() }
    }

    @available(iOS 26, *)
    private func accept(_ pcm: AVAudioPCMBuffer, _ stream: AsyncStream<AnalyzerInput>.Continuation)
    {
      queue.async { [weak self] in
        guard let self, self.safe else {
          self?.lost()
          return
        }
        if let request = self.request {
          request.append(pcm)
          return
        }
        // Keep only the onset while the system detector and the JS callback catch up.
        self.buffered.append(pcm)
        self.bufferedFrames += Int(pcm.frameLength)
        while self.bufferedFrames > Int(pcm.format.sampleRate * 2) {
          self.bufferedFrames -= Int(self.buffered.removeFirst().frameLength)
        }
        stream.yield(AnalyzerInput(buffer: pcm))
      }
    }

    private func detected() {
      queue.async { [weak self] in
        guard let self, self.safe else { return }
        self.send(["id": self.id, "kind": "speech"])
      }
    }

    func recognize() {
      guard safe, request == nil, recognizer.supportsOnDeviceRecognition else { return lost() }
      let request = SFSpeechAudioBufferRecognitionRequest()
      request.requiresOnDeviceRecognition = true
      request.shouldReportPartialResults = true
      self.request = request
      recognition = recognizer.recognitionTask(with: request) { [weak self] result, _ in
        guard let result else {
          self?.report("", final: true)
          return
        }
        self?.report(result.bestTranscription.formattedString, final: result.isFinal)
      }
      buffered.forEach { request.append($0) }
      buffered.removeAll()
    }

    private func report(_ text: String, final: Bool) {
      queue.async { [weak self] in
        guard let self, self.safe else { return }
        self.send(["id": self.id, "kind": "words", "text": text, "final": final])
      }
    }

    private func invalidate() {
      queue.async { [weak self] in self?.lost() }
    }

    private func lost() {
      guard !stopped else { return }
      stop()
      send(["id": id, "kind": "lost"])
    }

    func stop() {
      guard !stopped else { return }
      stopped = true
      observers.forEach(NotificationCenter.default.removeObserver)
      observers.removeAll()
      if tapped { engine.inputNode.removeTap(onBus: 0) }
      engine.stop()
      detection?.cancel()
      recognition?.cancel()
      recognition = nil
      request = nil
      buffered.removeAll()
    }
  }
}
