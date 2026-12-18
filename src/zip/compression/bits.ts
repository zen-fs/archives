// SPDX-License-Identifier: LGPL-3.0-or-later

/**
 * Reads bits least-significant first, as used by the legacy zip compression methods.
 * Reading past the end of the data yields zero bits.
 * @internal
 */
export class BitReader {
	protected position = 0;
	protected buffer = 0;
	protected available = 0;

	constructor(protected readonly data: Uint8Array) {}

	protected fill(bits: number): void {
		while (this.available < bits) {
			if (this.position < this.data.length) this.buffer |= this.data[this.position] << this.available;
			this.position++;
			this.available += 8;
		}
	}

	/**
	 * Returns the next `bits` bits (at most 24) without consuming them.
	 */
	public peek(bits: number): number {
		this.fill(bits);
		return this.buffer & ((1 << bits) - 1);
	}

	public skip(bits: number): void {
		this.fill(bits);
		this.buffer >>>= bits;
		this.available -= bits;
	}

	/**
	 * Consumes and returns the next `bits` bits (at most 24).
	 */
	public read(bits: number): number {
		const value = this.peek(bits);
		this.buffer >>>= bits;
		this.available -= bits;
		return value;
	}
}

/**
 * Copies `length` bytes that start `distance` bytes back, one at a time so that overlapping copies repeat.
 * Bytes before the start of `output` are zero. Returns the new output position.
 * @internal
 */
export function copyBack(output: Uint8Array, position: number, distance: number, length: number): number {
	const end = Math.min(position + length, output.length);
	for (; position < end; position++) {
		const source = position - distance;
		if (source >= 0) output[position] = output[source];
	}
	return position;
}
