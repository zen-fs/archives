import type { Backend, SharedConfig, UsageInfo } from '@zenfs/core';
import { FileSystem, Inode, isDirectory, Readonly, Sync } from '@zenfs/core';
import { S_IFDIR } from '@zenfs/core/constants';
import { basename, dirname, resolve } from '@zenfs/core/path';
import { withErrno } from 'kerium';
import { encodeUTF8, pick } from 'utilium';
import { _caseFold } from '../utils.js';
import * as tar from './tar.js';
import { debug, warn } from 'kerium/log';

/**
 * Options for TarFS file system instances.
 */
export interface TarOptions extends SharedConfig {
	/** The Tar file in a buffer. */
	data: Uint8Array;

	/** The name of the Tar file */
	name?: string;
}

export class TarFS extends Readonly(Sync(FileSystem)) {
	protected data: Uint8Array;
	protected files: Map<string, Uint8Array> = new Map();
	protected directories: Map<string, Set<string>> = new Map([['/', new Set()]]);

	protected inodes: Map<string, Inode> = new Map();
	#nextIno: bigint = 1n;

	public constructor(public readonly options: TarOptions) {
		super(0x2e746172, 'tarfs');

		this.data = options.data;
		this.label = options.name;

		for (let off = 0; off + 512 < this.data.length; off += 512) {
			const header = new tar.PosixHeader(this.data.buffer, this.data.byteOffset + off, 512);

			const magic = tar.decodeString(header.magic);
			const offStr = '0x' + off.toString(16);

			if (magic === tar.oldgnuMagic) debug(`tarfs: ${offStr} has oldgnu magic`);
			else if (magic !== tar.magic) {
				debug(`tarfs: skipping ${offStr}, bad magic`);
				continue;
			}

			const entry = header.toEntry();

			const name = resolve('/', entry.prefix ?? '', entry.name);
			const folded = _caseFold(this, name);

			let content: Uint8Array | undefined = this.data.subarray(off + 512, off + 512 + entry.size);
			const nBlocks = Math.ceil(entry.size / 512);
			off += nBlocks * 512;
			debug(`tarfs: skipping forward ${nBlocks} blocks`);

			if (entry.type == tar.TypeFlag.Lnk) {
				const target = _caseFold(this, resolve('/', entry.linkname));
				const inode = this.inodes.get(target);
				content = this.files.get(target);
				if (!inode || !content) {
					warn(`tarfs: ${name} is a link to a file that does not exist: ${target}`);
					continue;
				}

				inode.nlink++;
				this.inodes.set(folded, inode);
				this.files.set(folded, content);
				this.addToParent(folded);
				continue;
			}

			if (entry.type == tar.TypeFlag.Sym) {
				content = encodeUTF8(entry.linkname);
				entry.size = content.byteLength;
			}

			this.inodes.set(
				folded,
				// @todo support dev/rdev on Inode and pass that through here
				new Inode({
					...pick(entry, 'uid', 'gid', 'size'),
					mode: entry.mode | tar.typeMap[entry.type],
					mtimeMs: entry.mtime * 1000,
					nlink: 1,
					ino: ++this.#nextIno,
				})
			);
			// Archives can be put after each other, so a directory can already have something in it
			if (entry.type == tar.TypeFlag.Dir) this.directories.getOrInsertComputed(folded, () => new Set());
			else this.files.set(folded, content);

			this.addToParent(folded);
		}
	}

	protected addToParent(path: string): void {
		if (path === '/') return;

		if (!this.inodes.has('/')) this.inodes.set('/', new Inode({ mode: 0o755 | S_IFDIR, ino: 0n }));

		const dir = this.directories.get(dirname(path));
		if (dir) dir.add(basename(path));
		else warn('tarfs: can not add entry to non-existent directory: ' + path);
	}

	public usage(): UsageInfo {
		return {
			totalSpace: this.data.byteLength,
			freeSpace: 0,
		};
	}

	public statSync(path: string): Inode {
		const folded = _caseFold(this, path);
		const inode = this.inodes.get(folded);
		if (!inode) throw withErrno('ENOENT');
		return inode;
	}

	public readdirSync(path: string): string[] {
		const folded = _caseFold(this, path);
		const inode = this.inodes.get(folded);
		if (!inode) throw withErrno('ENOENT');
		if (!isDirectory(inode)) throw withErrno('ENOTDIR');
		const dir = this.directories.get(folded);
		if (!dir) throw withErrno('ENODATA');
		return Array.from(dir);
	}

	public readSync(path: string, buffer: Uint8Array, offset: number, end: number): number {
		const folded = _caseFold(this, path);
		const inode = this.inodes.get(folded);
		if (!inode) throw withErrno('ENOENT');
		if (isDirectory(inode)) throw withErrno('EISDIR');
		const data = this.files.get(folded);
		if (!data) throw withErrno('ENODATA');
		const chunk = data.subarray(offset, end);
		buffer.set(chunk);
		return chunk.byteLength;
	}
}

const _Tar = {
	name: 'Tar',
	options: {
		data: { type: Uint8Array, required: true },
		name: { type: 'string', required: false },
	},
	create(options: TarOptions) {
		return new TarFS(options);
	},
} as const satisfies Backend<TarFS, TarOptions>;
type _Tar = typeof _Tar;
export interface Tar extends _Tar {}
export const Tar: Tar = _Tar;
