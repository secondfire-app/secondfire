import AVFoundation
import Speech

/// Separate from the live player. Only local detector events and local text cross the bridge.
final class TurnCapture {
  typealias Protect = (@escaping () -> Void) throws -> Void
  private var active: Session?

  // All entry points run on the same queue as meetings and live calls.
  func start(
    _ id: String, locale: String, queue: DispatchQueue, available: Bool,
    protect: Protect, send: @escaping ([String: Any]) -> Void
  ) {
    stop()
    guard #available(iOS 26, *), available,
      let session = Session(id: id, locale: locale, queue: queue, send: send)
    else {
      send(["id": id, "kind": "lost"])
      return
    }
    active = session
    session.start(protect: protect)
  }

  func recognize(_ id: String) {
    if active?.id == id { active?.recognize() }
  }

  func stop(_ id: String? = nil) {
    guard id == nil || active?.id == id else { return }
    if id == nil { active?.lost() } else { active?.stop() }
    active = nil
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

    private static func valid(_ format: AVAudioFormat) -> Bool {
      format.sampleRate.isFinite && format.sampleRate > 0 && format.sampleRate <= 384_000
        && format.channelCount > 0
    }

    @available(iOS 26, *)
    func start(protect: Protect) {
      do {
        let detector = SpeechDetector(
          detectionOptions: .init(sensitivityLevel: .low), reportResults: true)
        let input = engine.inputNode
        try input.setVoiceProcessingEnabled(true)
        let source = input.outputFormat(forBus: 0)
        guard safe, Self.valid(source), let format = detector.availableCompatibleAudioFormats.first,
          Self.valid(format), let converter = AVAudioConverter(from: source, to: format)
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
        let tap: AVAudioNodeTapBlock = { [weak self] buffer, _ in
          guard Self.valid(buffer.format), buffer.format == source else {
            self?.invalidate()
            return
          }
          let capacity =
            ceil(
              Double(buffer.frameLength) * format.sampleRate / buffer.format.sampleRate) + 16
          guard capacity.isFinite, capacity > 0, capacity <= format.sampleRate * 2,
            let pcm = AVAudioPCMBuffer(
              pcmFormat: format, frameCapacity: AVAudioFrameCount(capacity))
          else {
            self?.invalidate()
            return
          }
          var supplied = false
          let status = converter.convert(to: pcm, error: nil) { _, flag in
            flag.pointee = supplied ? .noDataNow : .haveData
            if supplied { return nil }
            supplied = true
            return buffer
          }
          guard status != .error else {
            self?.invalidate()
            return
          }
          guard pcm.frameLength > 0 else { return }
          self?.accept(pcm, continuation)
        }
        // A route change inside installTap can raise an Objective-C exception on iOS 26.
        let current = input.outputFormat(forBus: 0)
        guard safe, Self.valid(current), current == source else { return lost() }
        try protect {
          input.installTap(onBus: 0, bufferSize: 1024, format: nil, block: tap)
        }
        tapped = true
        guard safe else { return lost() }
        try engine.start()
        guard engine.isRunning, safe else { return lost() }
        send(["id": id, "kind": "ready", "route": route, "echoCancelled": true])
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

    func lost() {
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
