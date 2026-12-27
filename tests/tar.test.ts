import { configureSingle, fs } from '@zenfs/core';
import { Tar } from '@zenfs/archives';
import { setupLogs } from '@zenfs/devel/tests/logs';
import { decodeUTF8, encodeUTF8 } from 'utilium';
import assert from 'node:assert/strict';
import { before, suite, test } from 'node:test';

setupLogs();

interface Entry {
	name: string;
	prefix?: string;
	type?: string;
	mode?: number;
	uid?: number;
	link?: string;
	data?: string;
}

/** Make a tar file in the POSIX format */
function makeTar(entries: Entry[]): Uint8Array {
	const blocks: Uint8Array[] = [];

	for (const { name, prefix = '', type = '0', mode = 0o644, uid = 0, link = '', data = '' } of entries) {
		const header = new Uint8Array(512);
		const contents = encodeUTF8(data);
		const put = (offset: number, text: string) => header.set(encodeUTF8(text), offset);
		const putNumber = (offset: number, length: number, value: number) => put(offset, value.toString(8).padStart(length - 1, '0'));

		put(0, name);
		putNumber(100, 8, mode);
		putNumber(108, 8, uid);
		putNumber(116, 8, 0);
		putNumber(124, 12, contents.byteLength);
		putNumber(136, 12, 1000);
		put(156, type);
		put(157, link);
		put(257, 'ustar\x0000');
		put(345, prefix);

		const padded = new Uint8Array(Math.ceil(contents.byteLength / 512) * 512);
		padded.set(contents);
		blocks.push(header, padded);
	}

	return new Uint8Array(Buffer.concat([...blocks, new Uint8Array(1024)]));
}

const long = 'd'.repeat(90);

suite('Tar', () => {
	before(() =>
		configureSingle({
			backend: Tar,
			data: makeTar([
				{ name: './', type: '5', mode: 0o755 },
				{ name: './bin/', type: '5', mode: 0o755 },
				{ name: './bin/program', mode: 0o4755, uid: 12, data: 'x'.repeat(600) },
				{ name: './bin/link', type: '2', link: 'program' },
				{ name: './bin/hard', type: '1', link: './bin/program' },
				{ name: './empty' },
				{ name: './\u00fcnic\\x2dode', data: 'name' },
				{ name: long + '/', type: '5', mode: 0o700 },
				{ name: 'file', prefix: long, data: 'prefix' },
				{ name: './last', data: 'last' },
			]),
		})
	);

	test('files', () => {
		assert.deepEqual(fs.readdirSync('/').sort(), ['bin', long, 'empty', 'last', '\u00fcnic\\x2dode'].sort());
		assert.equal(fs.readFileSync('/last', 'utf8'), 'last');
		assert.equal(fs.readFileSync('/empty', 'utf8'), '');
		assert.equal(fs.readFileSync('/bin/program', 'utf8'), 'x'.repeat(600));
	});

	test('metadata', () => {
		const stats = fs.statSync('/bin/program');
		assert.equal(stats.mode & 0o7777, 0o4755);
		assert.equal(stats.uid, 12);
		assert.equal(stats.mtimeMs, 1_000_000);
	});

	test('symbolic links', () => {
		assert.equal(fs.readlinkSync('/bin/link'), 'program');
		assert.equal(fs.lstatSync('/bin/link').size, 7);
		assert.equal(fs.readFileSync('/bin/link', 'utf8'), fs.readFileSync('/bin/program', 'utf8'));
	});

	test('hard links', () => {
		const [program, hard] = [fs.statSync('/bin/program'), fs.statSync('/bin/hard')];
		assert.equal(program.ino, hard.ino);
		assert.equal(program.nlink, 2);
		assert.equal(fs.readFileSync('/bin/hard', 'utf8'), fs.readFileSync('/bin/program', 'utf8'));
	});

	test('archives after each other', () => {
		const first = makeTar([
			{ name: './', type: '5', mode: 0o755 },
			{ name: './etc/', type: '5', mode: 0o755 },
			{ name: './etc/kept', data: 'kept' },
			{ name: './etc/replaced', data: 'before' },
		]);
		const second = makeTar([
			{ name: './', type: '5', mode: 0o755 },
			{ name: './etc/', type: '5', mode: 0o700 },
			{ name: './etc/replaced', data: 'after' },
			{ name: './etc/added', data: 'added' },
		]);
		const tar = Tar.create({ data: new Uint8Array(Buffer.concat([first, second])) });
		const contents = new Uint8Array(5);

		assert.deepEqual(tar.readdirSync('/etc'), ['kept', 'replaced', 'added']);
		assert.equal(tar.readSync('/etc/replaced', contents, 0, 5), 5);
		assert.equal(decodeUTF8(contents), 'after');
		assert.equal(tar.statSync('/etc').mode & 0o777, 0o700);
	});

	test('long names', () => {
		assert.equal(fs.readFileSync(`/${long}/file`, 'utf8'), 'prefix');
	});
});
