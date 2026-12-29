/**
 * Storage abstraction for original notebook attachments. The local filesystem
 * implementation is for development; an object-storage provider can replace it
 * without changing routes or services.
 */

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'text/plain': '.txt',
};

export interface AttachmentStorage {
  /** Store the original bytes and return an opaque key. */
  save(data: Buffer, contentType: string): Promise<string>;
  /** Store bytes under a specific opaque key (used by backup restore). */
  saveAt(key: string, data: Buffer): Promise<void>;
  read(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

export class LocalAttachmentStorage implements AttachmentStorage {
  private readonly root: string;

  constructor(root: string) {
    this.root = path.resolve(root);
  }

  private resolveKey(key: string): string {
    const target = path.resolve(this.root, key);
    if (target === this.root || !target.startsWith(this.root + path.sep)) {
      throw new Error('Invalid storage key.');
    }
    return target;
  }

  async save(data: Buffer, contentType: string): Promise<string> {
    const now = new Date();
    const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}${
      EXTENSIONS[contentType] ?? '.bin'
    }`;
    const target = this.resolveKey(key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data);
    return key;
  }

  async saveAt(key: string, data: Buffer): Promise<void> {
    const target = this.resolveKey(key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, data);
  }

  async read(key: string): Promise<Buffer> {
    return readFile(this.resolveKey(key));
  }

  async delete(key: string): Promise<void> {
    await unlink(this.resolveKey(key)).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

const configuredRoot = process.env.NOTEBOOK_STORAGE_DIR?.trim();
export const attachmentStorage: AttachmentStorage = new LocalAttachmentStorage(
  configuredRoot ? path.resolve(configuredRoot) : path.resolve(process.cwd(), 'data', 'notebook-uploads'),
);
