/**
 * KV Storage Client - QA Harness Orchestrator
 * Wrapper around Cloudflare KV namespace binding with helper methods
 * Per pre-flight ruling T6: includes getJson, putJson, listArtifacts, getArtifactText
 */

import { Env } from '../index';

export interface KVMetadata {
  key: string;
  expiration?: number;
  expirationTtl?: number;
  metadata?: unknown;
}

export interface ListOptions {
  prefix?: string;
  limit?: number;
  cursor?: string;
}

/**
 * KV Storage Client Class
 */
export class KVStorage {
  private namespace: KVNamespace;

  constructor(env: Env) {
    this.namespace = env.SESSIONS;
  }

  /**
   * Get a value from KV
   */
  async get(key: string, type: 'text' | 'json' | 'arrayBuffer' | 'stream' = 'text'): Promise<string | object | ArrayBuffer | ReadableStream | null> {
    switch (type) {
      case 'json':
        return this.namespace.get(key, 'json');
      case 'arrayBuffer':
        return this.namespace.get(key, 'arrayBuffer');
      case 'stream':
        return this.namespace.get(key, 'stream');
      default:
        return this.namespace.get(key, 'text');
    }
  }

  /**
   * Get value as text
   */
  async getText(key: string): Promise<string | null> {
    return this.namespace.get(key, 'text');
  }

  /**
   * Get value as JSON (T6 helper)
   */
  async getJson<T>(key: string): Promise<T | null> {
    return this.namespace.get(key, 'json') as Promise<T | null>;
  }

  /**
   * Put a value in KV
   */
  async put(key: string, value: string | ReadableStream | ArrayBuffer, options?: { expiration?: number; expirationTtl?: number; metadata?: unknown }): Promise<void> {
    await this.namespace.put(key, value, options);
  }

  /**
   * Put JSON data (T6 helper)
   */
  async putJson(key: string, value: unknown, options?: { expiration?: number; expirationTtl?: number; metadata?: unknown }): Promise<void> {
    await this.namespace.put(key, JSON.stringify(value), options);
  }

  /**
   * Delete a key from KV
   */
  async delete(key: string): Promise<void> {
    await this.namespace.delete(key);
  }

  /**
   * Delete multiple keys
   */
  async deleteMany(keys: string[]): Promise<void> {
    await Promise.all(keys.map(key => this.namespace.delete(key)));
  }

  /**
   * List keys with prefix (T6 helper - alias for list)
   */
  async listArtifacts(options: ListOptions = {}): Promise<{ keys: KVMetadata[]; list_complete: boolean; cursor?: string }> {
    const result = await this.namespace.list({
      prefix: options.prefix,
      limit: options.limit,
      cursor: options.cursor,
    });

    return {
      keys: result.keys.map(k => ({
        key: k.name,
        expiration: k.expiration,
        metadata: k.metadata,
      })),
      list_complete: result.list_complete,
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
   * Get artifact as JSON (T6 helper - alias for getJson)
   */
  async getArtifactJson<T>(key: string): Promise<T | null> {
    return this.getJson<T>(key);
  }

  /**
   * Put artifact as JSON (T6 helper - alias for putJson)
   */
  async putArtifactJson(key: string, value: unknown, options?: { expiration?: number; expirationTtl?: number; metadata?: unknown }): Promise<void> {
    return this.putJson(key, value, options);
  }

  /**
   * Get multiple values at once (using pipelining)
   */
  async getMany(keys: string[]): Promise<Map<string, string | null>> {
    const results = new Map<string, string | null>();
    await Promise.all(
      keys.map(async key => {
        const value = await this.getText(key);
        results.set(key, value);
      })
    );
    return results;
  }

  /**
   * Put multiple values at once
   */
  async putMany(entries: Array<{ key: string; value: string; options?: { expiration?: number; expirationTtl?: number } }>): Promise<void> {
    await Promise.all(
      entries.map(({ key, value, options }) => this.put(key, value, options))
    );
  }
}

/**
 * Factory function to create KVStorage instance
 */
export function createKVStorage(env: Env): KVStorage {
  return new KVStorage(env);
}