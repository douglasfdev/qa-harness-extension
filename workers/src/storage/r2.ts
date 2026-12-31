/**
 * R2 Storage Client - QA Harness Orchestrator
 * Wrapper around Cloudflare R2 bucket binding with helper methods
 * Per pre-flight ruling T6: includes getJson, putJson, listArtifacts, getArtifactText
 */

import { Env } from '../index';

export interface ArtifactMetadata {
  key: string;
  size: number;
  contentType: string;
  uploadedAt: number;
  etag: string;
  customMetadata?: Record<string, string>;
}

export interface UploadOptions {
  contentType?: string;
  customMetadata?: Record<string, string>;
  cacheControl?: string;
}

export interface ListOptions {
  prefix?: string;
  delimiter?: string;
  limit?: number;
  cursor?: string;
}

/**
 * R2 Storage Client Class
 */
export class R2Storage {
  private bucket: R2Bucket;

  constructor(env: Env) {
    this.bucket = env.ARTIFACTS;
  }

  /**
   * Upload a blob to R2
   */
  async put(key: string, data: ReadableStream | ArrayBuffer | string | Blob, options: UploadOptions = {}): Promise<ArtifactMetadata> {
    const object = await this.bucket.put(key, data, {
      httpMetadata: {
        contentType: options.contentType,
        cacheControl: options.cacheControl,
      },
      customMetadata: options.customMetadata,
    });

    return {
      key: object.key,
      size: object.size,
      contentType: object.httpMetadata?.contentType || options.contentType || 'application/octet-stream',
      uploadedAt: object.uploaded?.getTime() || Date.now(),
      etag: object.httpEtag,
      customMetadata: object.customMetadata,
    };
  }

  /**
   * Get an object from R2
   */
  async get(key: string): Promise<R2Object | null> {
    return this.bucket.get(key);
  }

  /**
   * Get object as text
   */
  async getText(key: string): Promise<string | null> {
    const object = await this.bucket.get(key);
    if (!object) return null;
    return object.text();
  }

  /**
   * Get object as JSON (T6 helper)
   */
  async getJson<T>(key: string): Promise<T | null> {
    const text = await this.getText(key);
    if (!text) return null;
    try {
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  }

  /**
   * Upload JSON data (T6 helper)
   */
  async putJson(key: string, data: unknown, options: Omit<UploadOptions, 'contentType'> = {}): Promise<ArtifactMetadata> {
    return this.put(key, JSON.stringify(data), {
      ...options,
      contentType: 'application/json',
    });
  }

  /**
   * Delete an object from R2
   */
  async delete(key: string): Promise<void> {
    await this.bucket.delete(key);
  }

  /**
   * Delete multiple objects
   */
  async deleteMany(keys: string[]): Promise<void> {
    await this.bucket.delete(keys);
  }

  /**
   * List artifacts with prefix (T6 helper)
   */
  async listArtifacts(options: ListOptions = {}): Promise<{ objects: ArtifactMetadata[]; truncated: boolean; cursor?: string }> {
    const result = await this.bucket.list({
      prefix: options.prefix,
      delimiter: options.delimiter,
      limit: options.limit,
      cursor: options.cursor,
    });

    return {
      objects: result.objects.map(obj => ({
        key: obj.key,
        size: obj.size,
        contentType: obj.httpMetadata?.contentType || 'application/octet-stream',
        uploadedAt: obj.uploaded?.getTime() || Date.now(),
        etag: obj.httpEtag,
        customMetadata: obj.customMetadata,
      })),
      truncated: result.truncated,
      cursor: result.cursor,
    };
  }

  /**
   * Get artifact as text (T6 helper - alias for getText)
   */
  async getArtifactText(key: string): Promise<string | null> {
    return this.getText(key);
  }

  /**
   * Generate signed URL for upload
   */
  async createSignedUploadUrl(key: string, expiresIn: number = 900): Promise<string> {
    // Note: R2 doesn't have native signed URLs in Workers yet
    // This would typically use a presigned URL from S3-compatible API
    // For now, return a placeholder that the extension can use
    return `https://${this.bucket.name}.r2.cloudflarestorage.com/${key}?upload=true&expires=${Date.now() + expiresIn * 1000}`;
  }

  /**
   * Generate signed URL for download
   */
  async createSignedDownloadUrl(key: string, expiresIn: number = 900): Promise<string> {
    return `https://${this.bucket.name}.r2.cloudflarestorage.com/${key}?download=true&expires=${Date.now() + expiresIn * 1000}`;
  }

  /**
   * Check if object exists
   */
  async exists(key: string): Promise<boolean> {
    const object = await this.bucket.head(key);
    return object !== null;
  }

  /**
   * Get object metadata without downloading
   */
  async head(key: string): Promise<ArtifactMetadata | null> {
    const object = await this.bucket.head(key);
    if (!object) return null;

    return {
      key: object.key,
      size: object.size,
      contentType: object.httpMetadata?.contentType || 'application/octet-stream',
      uploadedAt: object.uploaded?.getTime() || Date.now(),
      etag: object.httpEtag,
      customMetadata: object.customMetadata,
    };
  }
}

/**
 * Factory function to create R2Storage instance
 */
export function createR2Storage(env: Env): R2Storage {
  return new R2Storage(env);
}