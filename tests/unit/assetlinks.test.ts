import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const readText = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const statements = JSON.parse(readText('public/.well-known/assetlinks.json'));

const UPLOAD_KEY_FINGERPRINT =
  'F6:F7:B1:5E:41:5A:61:A1:18:AF:6F:82:8A:62:10:AC:27:9D:0D:97:53:4C:DC:5C:27:39:03:BD:01:C6:C9:37';

describe('vínculo de domínio do aplicativo Android', () => {
  it('declara o pacote definitivo com abertura de links do domínio', () => {
    expect(Array.isArray(statements)).toBe(true);
    expect(statements).toHaveLength(1);
    expect(statements[0].relation).toEqual([
      'delegate_permission/common.handle_all_urls'
    ]);
    expect(statements[0].target.namespace).toBe('android_app');
    expect(statements[0].target.package_name).toBe('br.com.jobecomissoes.app');
  });

  it('contém a impressão da chave de upload em formato SHA-256 válido', () => {
    const fingerprints: string[] =
      statements[0].target.sha256_cert_fingerprints;
    expect(fingerprints).toContain(UPLOAD_KEY_FINGERPRINT);
    for (const fingerprint of fingerprints) {
      expect(fingerprint).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
    }
  });

  it('rewrite da SPA não captura /.well-known/ nem /api/', () => {
    const vercel = JSON.parse(readText('vercel.json'));
    const spaRewrite = vercel.rewrites.find(
      (rewrite: any) => rewrite.destination === '/index.html'
    );
    expect(spaRewrite.source).toContain('.well-known/');
    expect(spaRewrite.source).toContain('api/');
  });
});
