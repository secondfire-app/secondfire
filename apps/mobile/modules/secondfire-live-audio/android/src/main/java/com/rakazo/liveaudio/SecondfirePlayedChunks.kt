package com.rakazo.liveaudio

/** Which chunks of speech the speaker has played to their end. */
internal class SecondfirePlayedChunks {
  private val written = ArrayDeque<Pair<Int, Long>>()

  /** The chunk was handed to the speaker whole, and ends at this frame. */
  @Synchronized
  fun wrote(id: Int, endFrame: Long) {
    written.addLast(id to endFrame)
  }

  /** The speaker is at this frame. Gives each chunk that ended before it once. */
  @Synchronized
  fun playedTo(frame: Long): List<Int> = buildList {
    while (written.isNotEmpty() && written.first().second <= frame) add(written.removeFirst().first)
  }

  /** What was handed over is dropped. */
  @Synchronized
  fun clear() = written.clear()
}
