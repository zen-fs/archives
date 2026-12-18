// SPDX-License-Identifier: LGPL-3.0-or-later
import { withErrno } from 'kerium';
import { BitReader, copyBack } from './bits.js';

const maxCodeLength = 16;

/**
 * A Shannon-Fano tree, decoded with a single lookup of the next 16 bits.
 * Each table entry holds the symbol shifted left by 5, or'd with its code length.
 */
class ShannonFanoTree {
	protected readonly table = new Uint32Array(1 << maxCodeLength);

	/**
	 * Reads a tree of `size` symbols, encoded as byte-sized runs of code lengths.
	 * @see http://pkware.com/documents/casestudies/APPNOTE.TXT#:~:text=5.3.4
	 */
	constructor(reader: BitReader, size: number) {
		const lengths = new Uint8Array(size);
		let filled = 0;
		for (let runs = reader.read(8) + 1; runs > 0; runs--) {
			const run = reader.read(8);
			const end = filled + (run >> 4) + 1;
			if (end > size) throw withErrno('EINVAL', 'Invalid Implode tree: too many code lengths');
			lengths.fill((run & 15) + 1, filled, end);
			filled = end;
		}
		if (filled != size) throw withErrno('EINVAL', 'Invalid Implode tree: too few code lengths');

		const order = Array.from(lengths.keys()).sort((a, b) => lengths[a] - lengths[b] || a - b);

		let code = 0,
			increment = 0,
			lastLength = 0;
		for (let i = size - 1; i >= 0; i--) {
			code += increment;
			const symbol = order[i];
			const length = lengths[symbol];
			if (length != lastLength) {
				lastLength = length;
				increment = 1 << (maxCodeLength - length);
			}
			if (code >= 1 << maxCodeLength) throw withErrno('EINVAL', 'Invalid Implode tree: oversubscribed code lengths');

			let reversed = 0;
			for (let bit = 0; bit < maxCodeLength; bit++) reversed |= ((code >> bit) & 1) << (maxCodeLength - 1 - bit);

			for (let index = reversed; index < this.table.length; index += 1 << length) this.table[index] = (symbol << 5) | length;
		}
	}

	public decode(reader: BitReader): number {
		const entry = this.table[reader.peek(maxCodeLength)];
		if (!entry) throw withErrno('EINVAL', 'Invalid Implode data: unassigned code');
		reader.skip(entry & 31);
		return entry >>> 5;
	}
}

/**
 * Decompresses data compressed with the Implode method.
 * Bit 1 of `flags` selects an 8K window instead of 4K, and bit 2 means literals are encoded with their own tree.
 * @see http://pkware.com/documents/casestudies/APPNOTE.TXT#:~:text=5.3
 */
export function explode(data: Uint8Array, uncompressedSize: number, flags: number): Uint8Array {
	const output = new Uint8Array(uncompressedSize);
	const reader = new BitReader(data);

	const literals = flags & 4 ? new ShannonFanoTree(reader, 256) : null;
	const lengths = new ShannonFanoTree(reader, 64);
	const distances = new ShannonFanoTree(reader, 64);

	const distanceBits = flags & 2 ? 7 : 6;
	const minLength = literals ? 3 : 2;

	let position = 0;
	while (position < uncompressedSize) {
		if (reader.read(1)) {
			output[position++] = literals ? literals.decode(reader) : reader.read(8);
			continue;
		}

		const low = reader.read(distanceBits);
		const distance = ((distances.decode(reader) << distanceBits) | low) + 1;
		let length = lengths.decode(reader);
		if (length == 63) length += reader.read(8);
		position = copyBack(output, position, distance, length + minLength);
	}

	return output;
}
