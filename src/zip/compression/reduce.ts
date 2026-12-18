// SPDX-License-Identifier: LGPL-3.0-or-later
import { withErrno } from 'kerium';
import { BitReader, copyBack } from './bits.js';

const maxFollowers = 32;
const escape = 144;

/**
 * Decompresses data compressed with the Reduce method using compression factor `factor` (1 to 4).
 * @see http://pkware.com/documents/casestudies/APPNOTE.TXT#:~:text=5.2
 */
export function unreduce(data: Uint8Array, uncompressedSize: number, factor: number): Uint8Array {
	const output = new Uint8Array(uncompressedSize);
	const reader = new BitReader(data);

	const followers = new Uint8Array(256 * maxFollowers);
	const followerCount = new Uint8Array(256);
	const indexBits = new Uint8Array(256);

	for (let byte = 255; byte >= 0; byte--) {
		const count = reader.read(6);
		if (count > maxFollowers) throw withErrno('EINVAL', `Invalid Reduce follower set size ${count}`);
		followerCount[byte] = count;
		indexBits[byte] = Math.max(1, 32 - Math.clz32(count - 1));
		for (let i = 0; i < count; i++) followers[byte * maxFollowers + i] = reader.read(8);
	}

	const lengthMask = 0xff >> factor;
	let last = 0,
		state = 0,
		length = 0,
		lengthByte = 0,
		position = 0;

	while (position < uncompressedSize) {
		const byte = !followerCount[last] || reader.read(1) ? reader.read(8) : followers[last * maxFollowers + reader.read(indexBits[last])];
		last = byte;

		switch (state) {
			case 0:
				if (byte == escape) state = 1;
				else output[position++] = byte;
				break;
			case 1:
				if (!byte) {
					output[position++] = escape;
					state = 0;
					break;
				}
				lengthByte = byte;
				length = byte & lengthMask;
				state = length == lengthMask ? 2 : 3;
				break;
			case 2:
				length += byte;
				state = 3;
				break;
			case 3: {
				const distance = ((lengthByte >> (8 - factor)) << 8) + byte + 1;
				position = copyBack(output, position, distance, length + 3);
				state = 0;
				break;
			}
		}
	}

	return output;
}
