package com.rakazo.liveaudio

import org.junit.Assert.assertEquals
import org.junit.Test

class SecondfirePlayedChunksTest {
  @Test
  fun tellsOfEachChunkOnceAndOnlyWhenItWasPlayedToItsEnd() {
    val chunks = SecondfirePlayedChunks()
    chunks.wrote(4, 2400)
    chunks.wrote(6, 4800)
    assertEquals(emptyList<Int>(), chunks.playedTo(2399))
    assertEquals(listOf(4), chunks.playedTo(4799))
    chunks.clear()
    chunks.wrote(9, 2400)
    assertEquals(listOf(9), chunks.playedTo(4800))
    assertEquals(emptyList<Int>(), chunks.playedTo(9600))
  }
}
