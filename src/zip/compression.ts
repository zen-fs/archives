// SPDX-License-Identifier: LGPL-3.0-or-later
import { deflateSync, inflateSync } from 'fflate';
import { explode } from './compression/implode.js';
import { unreduce } from './compression/reduce.js';
import { unshrink } from './compression/shrink.js';

/**
 * 4.4.5
 */
export enum CompressionMethod {
	STORED = 0,
	SHRUNK = 1,
	REDUCED_1 = 2,
	REDUCED_2 = 3,
	REDUCED_3 = 4,
	REDUCED_4 = 5,
	IMPLODE = 6,
	DEFLATE = 8,
	DEFLATE64 = 9,
	TERSE_OLD = 10,
	BZIP2 = 12,
	LZMA = 14,
	TERSE_NEW = 18,
	LZ77 = 19,
	WAVPACK = 97,
	PPMD = 98,
}

export type decompress = (data: Uint8Array, compressedSize: number, uncompressedSize: number, flags: number) => Uint8Array;

/**
 * Maps CompressionMethod to function that decompresses.
 */
export const decompressionMethods: { [method in CompressionMethod]?: decompress } = {
	[CompressionMethod.DEFLATE](data): Uint8Array {
		return inflateSync(data);
	},
	[CompressionMethod.STORED](data, compressedSize, uncompressedSize): Uint8Array {
		return data.subarray(0, compressedSize);
	},
	[CompressionMethod.SHRUNK](data, compressedSize, uncompressedSize): Uint8Array {
		return unshrink(data.subarray(0, compressedSize), uncompressedSize);
	},
	[CompressionMethod.REDUCED_1](data, compressedSize, uncompressedSize): Uint8Array {
		return unreduce(data.subarray(0, compressedSize), uncompressedSize, 1);
	},
	[CompressionMethod.REDUCED_2](data, compressedSize, uncompressedSize): Uint8Array {
		return unreduce(data.subarray(0, compressedSize), uncompressedSize, 2);
	},
	[CompressionMethod.REDUCED_3](data, compressedSize, uncompressedSize): Uint8Array {
		return unreduce(data.subarray(0, compressedSize), uncompressedSize, 3);
	},
	[CompressionMethod.REDUCED_4](data, compressedSize, uncompressedSize): Uint8Array {
		return unreduce(data.subarray(0, compressedSize), uncompressedSize, 4);
	},
	[CompressionMethod.IMPLODE](data, compressedSize, uncompressedSize, flags): Uint8Array {
		return explode(data.subarray(0, compressedSize), uncompressedSize, flags);
	},
};

export type compress = (data: Uint8Array) => Uint8Array;

/**
 * Maps CompressionMethod to function that compresses.
 */
export const compressionMethods: { [method in CompressionMethod]?: compress } = {
	[CompressionMethod.DEFLATE](data): Uint8Array {
		return deflateSync(data);
	},
	[CompressionMethod.STORED](data): Uint8Array {
		return data;
	},
};
