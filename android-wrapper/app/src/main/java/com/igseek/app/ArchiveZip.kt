package com.igseek.app

/** Validate a standard ZIP container without opening an entry or decompressing data. */
internal object ArchiveZip {
    const val MAX_BYTES = 1024 * 1024
    const val CHUNK_BYTES = 24 * 1024
    const val MIN_BYTES = 22

    private val filename = Regex("^[\\p{L}\\p{N}_][\\p{L}\\p{M}\\p{N}_.() -]*\\.[zZ][iI][pP]$")
    private val reserved = Regex("^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])\\.", RegexOption.IGNORE_CASE)
    fun validName(name: String): Boolean =
        name.length in 5..160 && name.toByteArray(Charsets.UTF_8).size <= 180 &&
            !name.contains("..") && !reserved.containsMatchIn(name) && filename.matches(name)

    private fun u16(bytes: ByteArray, offset: Int) =
        (bytes[offset].toInt() and 255) or ((bytes[offset + 1].toInt() and 255) shl 8)

    private fun u32(bytes: ByteArray, offset: Int) =
        u16(bytes, offset).toLong() or (u16(bytes, offset + 2).toLong() shl 16)

    fun validContainer(bytes: ByteArray): Boolean {
        if (bytes.size !in MIN_BYTES..MAX_BYTES) return false
        // At most the maximum standard ZIP comment can follow the end record.
        val last = bytes.size - MIN_BYTES
        for (end in last downTo (last - 65_535).coerceAtLeast(0)) {
            if (u32(bytes, end) != 0x06054b50L || end + MIN_BYTES + u16(bytes, end + 20) != bytes.size) continue
            return validDirectory(bytes, end)
        }
        return false
    }

    private fun validDirectory(bytes: ByteArray, end: Int): Boolean {
        val total = u16(bytes, end + 10)
        val size = u32(bytes, end + 12)
        val start = u32(bytes, end + 16)
        // No appended code, multi-disk, ZIP64 or encrypted archives in the app export.
        if (u16(bytes, end + 4) != 0 || u16(bytes, end + 6) != 0 || total != u16(bytes, end + 8) ||
            total > 4096 || start + size != end.toLong()) return false
        if (total == 0) return start == 0L && size == 0L
        if (start < 30 || u32(bytes, 0) != 0x04034b50L) return false
        val directory = start.toInt()
        var cursor = directory
        val offsets = mutableSetOf<Int>()
        repeat(total) {
            if (cursor > end - 46 || u32(bytes, cursor) != 0x02014b50L) return false
            val flags = u16(bytes, cursor + 8)
            val compression = u16(bytes, cursor + 10)
            val compressedBytes = u32(bytes, cursor + 20)
            val sizeBytes = u32(bytes, cursor + 24)
            val nameLength = u16(bytes, cursor + 28)
            val next = cursor + 46 + nameLength + u16(bytes, cursor + 30) + u16(bytes, cursor + 32)
            val local = u32(bytes, cursor + 42)
            if (next > end || nameLength == 0 || local > directory - 30L || !offsets.add(local.toInt()) ||
                u16(bytes, cursor + 34) != 0 || flags and 0x41 != 0 ||
                compression !in listOf(0, 8) || (compression == 0 && compressedBytes != sizeBytes)) return false
            val pos = local.toInt()
            if (u32(bytes, pos) != 0x04034b50L || u16(bytes, pos + 6) != flags ||
                u16(bytes, pos + 8) != compression || u16(bytes, pos + 26) != nameLength) return false
            val content = pos + 30 + nameLength + u16(bytes, pos + 28)
            if (content + compressedBytes > directory || (!safeEntryName(bytes, cursor + 46, nameLength))) return false
            for (i in 0 until nameLength) if (bytes[pos + 30 + i] != bytes[cursor + 46 + i]) return false
            if (flags and 8 == 0 && (u32(bytes, pos + 14) != u32(bytes, cursor + 16) ||
                u32(bytes, pos + 18) != compressedBytes || u32(bytes, pos + 22) != sizeBytes)) return false
            cursor = next
        }
        return cursor == end
    }

    private fun safeEntryName(bytes: ByteArray, start: Int, length: Int): Boolean {
        var segment = start
        for (pos in start until start + length) {
            when (bytes[pos].toInt()) {
                0, 58, 92 -> return false // NUL, drive/stream marker, Windows path separator
                47 -> { // slash
                    if (pos == start || isParentSegment(bytes, segment, pos)) return false
                    segment = pos + 1
                }
            }
        }
        return !isParentSegment(bytes, segment, start + length)
    }

    private fun isParentSegment(bytes: ByteArray, start: Int, end: Int): Boolean =
        end - start == 2 && bytes[start] == 46.toByte() && bytes[start + 1] == 46.toByte()
}
