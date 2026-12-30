import AVFoundation

// Run by plugins/watch-call-link.test.js. Plays chunks that arrive at given times, on a clock and
// a speaker of its own: nothing here waits, and the same arrivals always sound the same.

let chunk = 100
let step = 10

struct Arrival {
  let at: Int
  var loud = true
  var pauseMs: Int?
}

/// The gaps the player reported while the last arrivals played, in milliseconds.
var reported: [Int] = []
/// How long the speech was missing in each, in milliseconds.
var reportedLate: [Int] = []
// SECONDFIRE: call-order
/// The chunks the player said it played, by the order they arrived in.
var played: [Int] = []
/// Those it said so of though they had not come out of the speaker.
var playedTooSoon: [Int] = []

/// When the system stops the engine by itself, every buffer is reported as played at once. This is
/// when that reaches the player.
enum Reports {
  case beforeNotice, afterNotice, afterRestart
}

/// What the caller hears, as stretches of speech ("S"), quiet from the model ("q") and nothing ("-").
/// The system can stop the engine for a while, as when headphones connect.
func heard(
  _ arrivals: [Arrival], engineStops: Range<Int>? = nil,
  reports: Reports? = nil, reportedAfter: TimeInterval = 0.09 // SECONDFIRE: call-order
) -> String {
  let format = AVAudioFormat(standardFormatWithSampleRate: 24_000, channels: 1)!
  let engine = AVAudioEngine()
  var now = 0
  var timers: [(at: Int, run: () -> Void)] = []
  var queued: [(kind: Character, left: Int, id: Int, heard: () -> Void)] = []
  // SECONDFIRE: call-order
  /// A buffer comes out 90 ms after its last step began, so 80 ms after its end; less for rounding.
  let latency = 0.079
  var stopped = false
  var node: AVAudioPlayerNode?
  var rendered = 0
  var cameOut: Set<Int> = []
  var dropped: [() -> Void] = []
  let after = { (delay: TimeInterval, run: @escaping () -> Void) in
    timers.append((now + Int((delay * 1000).rounded()), run))
  }
  let player = LiveSpeechPlayer(
    format: format, queue: .main,
    device: .init(
      now: { TimeInterval(now) / 1000 }, after: after,
      schedule: { buffer, heard in
        let level = buffer.floatChannelData![0][0]
        let id = Int((level * 32_768).rounded()) - 8_000 // SECONDFIRE: call-order
        queued.append(
          (level > 0.1 ? "S" : level > 0 ? "q" : "-", Int(buffer.frameLength) / 24, id, heard))
      },
      // SECONDFIRE: call-order
      rendered: { !stopped && node?.isPlaying == true ? TimeInterval(rendered) / 1000 : nil },
      latency: { latency }))
  reported = []
  reportedLate = []
  player.onGap = {
    reported.append(Int(($0 * 1000).rounded()))
    reportedLate.append(Int(($1 * 1000).rounded()))
  }
  // SECONDFIRE: call-order
  played = []
  playedTooSoon = []
  player.onPlayed = {
    played.append($0)
    if !cameOut.contains($0) { playedTooSoon.append($0) }
  }
  player.onStarted = { rendered = 0 }
  node = player.node
  engine.attach(player.node)
  engine.connect(player.node, to: engine.mainMixerNode, format: format)
  try! engine.enableManualRenderingMode(.offline, format: format, maximumFrameCount: 240)
  try! engine.start()
  player.engineStarted()

  var arriving = arrivals[...]
  var stretches: [(kind: Character, ms: Int)] = []
  while now < arrivals.last!.at + 2_000 {
    // SECONDFIRE: call-order
    if now == engineStops?.lowerBound {
      stopped = true
      dropped = queued.map(\.heard)
      queued = []
      if reports == .beforeNotice { dropped.forEach { $0() } }
    }
    let notice = reports == .beforeNotice ? 50 : 0 // SECONDFIRE: call-order
    if let stop = engineStops?.lowerBound, now == stop + notice {
      player.engineStopped()
      queued = []
      if reports == .afterNotice { dropped.forEach { $0() } } // SECONDFIRE: call-order
    }
    if now == engineStops?.upperBound {
      stopped = false // SECONDFIRE: call-order
      player.engineStarted()
      if reports == .afterRestart { dropped.forEach { $0() } }
    }
    while let next = arriving.first, next.at <= now {
      arriving.removeFirst()
      let id = arrivals.count - arriving.count - 1 // SECONDFIRE: call-order
      let samples = [Int16](repeating: next.loud ? 8_000 + Int16(id) : 100, count: chunk * 24)
      player.enqueue(
        samples.withUnsafeBufferPointer { Data(buffer: $0) },
        afterPause: next.pauseMs.map { TimeInterval($0) / 1000 },
        id: id) // SECONDFIRE: call-order
    }
    let due = timers.filter { $0.at <= now }
    timers.removeAll { $0.at <= now }
    due.forEach { $0.run() }
    var kind: Character = "-"
    if player.node.isPlaying, !stopped { rendered += step } // SECONDFIRE: call-order
    if player.node.isPlaying, !stopped, !queued.isEmpty {
      kind = queued[0].kind
      queued[0].left -= step
      // The speaker reports a buffer about this long after it was handed over.
      if queued[0].left <= 0 {
        // SECONDFIRE: call-order
        let done = queued.removeFirst()
        after(0.09) { if !stopped { cameOut.insert(done.id) } }
        after(reportedAfter, done.heard)
      }
    }
    if stretches.last?.kind == kind {
      stretches[stretches.count - 1].ms += step
    } else {
      stretches.append((kind, step))
    }
    now += step
  }
  return stretches.dropFirst().dropLast().map { "\($0.kind)\($0.ms)" }.joined(separator: " ")
}

func expect(_ actual: String, _ expected: String, line: Int = #line) {
  guard actual != expected else { return }
  FileHandle.standardError.write(Data("main.swift:\(line): expected \(expected), got \(actual)\n".utf8))
  exit(1)
}

// Smooth replies never use up the head start: a chunk a little late still leaves no gap.
do {
  let replies = (0..<8).flatMap { reply in (0..<6).map { Arrival(at: reply * 2_000 + $0 * chunk) } }
  let last = (0..<10).map { Arrival(at: 16_000 + $0 * chunk + ($0 == 5 ? 60 : 0)) }
  let stretches = heard(replies + last).split(separator: " ")
  expect(
    stretches.filter { $0.first == "S" }.joined(separator: " "),
    [String](repeating: "S600", count: 8).joined(separator: " ") + " S1000")
}

/// A model that speaks for a second and pauses, over and over, and what the server passes on of it:
/// 400 ms of each pause, then nothing, then the last quiet chunk together with the next word.
func sentences(pause: Int) -> [Arrival] {
  (0..<5).flatMap { sentence -> [Arrival] in
    let start = sentence * (1_000 + pause)
    let speech = (0..<10).map { Arrival(at: start + $0 * chunk) }
    let quiet = (10..<14).map { Arrival(at: start + $0 * chunk, loud: false) }
    let held = Arrival(at: start, loud: false, pauseMs: pause - 400 - chunk)
    return (sentence > 0 ? [held] : []) + speech + quiet
  }
}

/// The same with one chunk late, and with it whatever waits behind it on the connection.
func delay(_ arrivals: [Arrival], chunk stuck: Int, by late: Int) -> [Arrival] {
  arrivals.enumerated().map { index, arrival in
    let at = index < stuck ? arrival.at : max(arrival.at, arrivals[stuck].at + late)
    return Arrival(at: at, loud: arrival.loud, pauseMs: arrival.pauseMs)
  }
}

/// How long the caller hears each pause between the sentences.
func pauses(_ arrivals: [Arrival]) -> String {
  let sound = heard(arrivals).split(separator: " ")
  let quiet = sound.split { $0.first == "S" }.map { $0.reduce(0) { $0 + Int($1.dropFirst())! } }
  return quiet.prefix(4).map(String.init).joined(separator: " ")
}

// A pause between sentences lasts as long as the speaker made it, however many there are, also
// once a gap has made the player hold back more: the one here is the first stretch without speech.
for pause in stride(from: 500, through: 1_000, by: 100) {
  expect(pauses(sentences(pause: pause)), "\(pause) \(pause) \(pause) \(pause)")
  let afterGap = pauses(delay(sentences(pause: pause), chunk: 5, by: 120))
  expect(afterGap, "170 \(pause) \(pause) \(pause)")
}

// Speech that fell behind catches up in the pauses instead of staying late for the whole call.
do {
  let sound = pauses(delay(sentences(pause: 700), chunk: 5, by: 1_500))
  expect(sound.split(separator: " ").dropFirst().joined(separator: " "), "500 500 500")
}

// The last words play also when they are shorter than the head start and nothing follows them.
do {
  let speech = (0..<3).map { Arrival(at: $0 * chunk) }
  let sound = heard(speech + [Arrival(at: 500, pauseMs: 130)])
  expect(sound, "S300 -280 S100")
}

/// The silences in the middle of speech, in milliseconds.
func gaps(in sound: String) -> [Int] {
  let parts = sound.split(separator: " ")
  return parts.indices.dropFirst().dropLast().compactMap { index in
    let between = parts[index - 1].first == "S" && parts[index + 1].first == "S"
    return parts[index].first == "-" && between ? Int(parts[index].dropFirst()) : nil
  }
}

// Every gap is reported as long as the caller hears it, and no pause or new reply is.
for late in [0, 120, 180, 260, 600, 1_500] {
  let gap = gaps(in: heard(delay(sentences(pause: 700), chunk: 32, by: late)))
  expect("\(reported)", "\(gap)")
  expect("\(gap.count)", late > 0 ? "1" : "0")
}
// A pause that ends late is a gap for as long as it is late, unless it is one the server cut short,
// which can have been any length.
for late in [0, 300, 600, 1_500] {
  let sound = pauses(delay(sentences(pause: 700), chunk: 14, by: late))
  let excess = Int(sound.split(separator: " ")[0])! - 700
  expect("\(reported)", late > 0 ? "[\(excess)]" : "[]")
  expect("\(excess > 0)", "\(late > 0)")
}
do {
  _ = heard(delay(sentences(pause: 1_500), chunk: 14, by: 2_000))
  expect("\(reported)", "[]")
}
// A first reply starts with one chunk to spare, so the speech is missing for as long as a chunk is
// late beyond that, however long the player then waits to win its lead back.
for beyond in [10, 60, 100, 200] {
  let speech = (0..<10).map { Arrival(at: $0 * chunk) }
  let gap = gaps(in: heard(delay(speech, chunk: 5, by: chunk + beyond)))
  expect("\(reported)", "\(gap)")
  expect("\(reportedLate)", "[\(beyond)]")
}
// So it is when the speech goes on at its own pace, and the player has to wait for a second chunk.
do {
  let gap = gaps(in: heard((0..<10).map { Arrival(at: $0 * chunk + ($0 < 5 ? 0 : 300)) }))
  expect("\(reported)", "\(gap)")
  expect("\(reportedLate)", "[200]")
  expect("\(gap[0] > 200)", "true")
}
// A provider that marks no pauses: only a short wait is surely a gap.
for late in [260, 320, 400] {
  let speech = (0..<10).map { Arrival(at: $0 * chunk) }
  let gap = gaps(in: heard(delay(speech, chunk: 5, by: late)))
  expect("\(reported)", "\(gap)")
  expect("\(gap.count)", "1")
}
do {
  _ = heard((0..<10).map { Arrival(at: $0 * chunk) }, engineStops: 450..<700)
  expect("\(reported)", "[250]")
  expect("\(reportedLate)", "[250]")
}
do {
  _ = heard((0..<3).flatMap { reply in (0..<6).map { Arrival(at: reply * 2_000 + $0 * chunk) } })
  expect("\(reported)", "[]")
}
// SECONDFIRE: call-order
// Each chunk is reported once, in order and only when it came out, also around gaps and pauses and
// when the speaker reports it a little early.
let speech = (0..<10).map { Arrival(at: $0 * chunk + ($0 < 5 ? 0 : 300), pauseMs: $0 == 7 ? 200 : nil) }
for early in [0, 0.03, 0.09] {
  _ = heard(speech, reportedAfter: 0.09 - early)
  expect("\(played) \(playedTooSoon)", "\(Array(0..<10)) []")
}
// So it is when headphones are unplugged at any moment, whichever comes first: the buffers reported
// as played, the notice that the engine stopped, or its restart.
for reports in [Reports.beforeNotice, .afterNotice, .afterRestart] {
  for stop in stride(from: 100, through: 2_000, by: step) {
    _ = heard(speech, engineStops: stop..<(stop + 250), reports: reports)
    expect("\(reports) \(stop) \(played) \(playedTooSoon)", "\(reports) \(stop) \(Array(0..<10)) []")
  }
}
