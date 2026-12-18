// SPDX-License-Identifier: LGPL-3.0-or-later
import { withErrno } from 'kerium';
import { BitReader } from './bits.js';

const maxCodeSize = 13;
const maxCodes = 1 << maxCodeSize;
const control = 256;
const firstDynamic = 257;

/**
 * Decompresses data compressed with the Shrink method (dynamic LZW with partial clearing).
 * @see http://pkware.com/documents/casestudies/APPNOTE.TXT#:~:text=5.1
 */
export function unshrink(data: Uint8Array, uncompressedSize: number): Uint8Array {
	const output = new Uint8Array(uncompressedSize);
	const reader = new BitReader(data);

	// Strings are resolved through prefix links when decoded, since a cleared prefix's slot can be reused by a different string.
	const prefix = new Int16Array(maxCodes);
	const suffix = new Uint8Array(maxCodes);
	const inUse = new Uint8Array(maxCodes).fill(1, 0, firstDynamic);
	const stack = new Uint8Array(maxCodes);

	let codeSize = 9,
		nextFree = firstDynamic,
		previous = -1,
		previousFirst = 0,
		position = 0;

	function partialClear(): void {
		const isPrefix = new Uint8Array(maxCodes);
		for (let code = firstDynamic; code < maxCodes; code++) {
			if (inUse[code]) isPrefix[prefix[code]] = 1;
		}
		for (let code = firstDynamic; code < maxCodes; code++) {
			if (!isPrefix[code]) inUse[code] = 0;
		}
		nextFree = firstDynamic;
		while (nextFree < maxCodes && inUse[nextFree]) nextFree++;
	}

	function add(first: number): void {
		if (previous == -1 || nextFree >= maxCodes) return;
		inUse[nextFree] = 1;
		prefix[nextFree] = previous;
		suffix[nextFree] = first;
		while (nextFree < maxCodes && inUse[nextFree]) nextFree++;
	}

	/** Writes the string for `code` to the output and returns its first byte. */
	function write(code: number): number {
		let depth = 0;
		for (; code >= firstDynamic; code = prefix[code]) {
			if (depth == maxCodes - 1) throw withErrno('EINVAL', 'Invalid Shrink data: cyclic code');
			stack[depth++] = suffix[code];
		}
		stack[depth++] = code;
		for (let i = depth - 1; i >= 0 && position < uncompressedSize; i--) output[position++] = stack[i];
		return code;
	}

	while (position < uncompressedSize) {
		const code = reader.read(codeSize);

		if (code == control) {
			const action = reader.read(codeSize);
			if (action == 1 && codeSize < maxCodeSize) codeSize++;
			else if (action == 2) partialClear();
			else throw withErrno('EINVAL', `Invalid Shrink control code ${action} at code size ${codeSize}`);
			continue;
		}

		if (inUse[code]) {
			const first = write(code);
			add(first);
			previousFirst = first;
		} else if (code == nextFree && previous != -1) {
			add(previousFirst);
			previousFirst = write(code);
		} else {
			throw withErrno('EINVAL', `Invalid Shrink code ${code}`);
		}

		previous = code;
	}

	return output;
}
