import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

/**
 * Contrato de leitura do catálogo: commission_rate de services só é
 * lida pela RPC interna do dono. Pedir a coluna direto na tabela
 * (SELECT ou retorno de insert/update) é recusado pelo banco e já
 * derrubou a Gestão inteira, escondendo cadastro existente e
 * recusando cadastro novo de serviço. Este contrato barra a volta
 * desse padrão em qualquer PR.
 */
describe('leitura do catálogo do dono', () => {
  it('serviços são lidos pela RPC interna da sessão', () => {
    const repository = read('services/serviceRepository.ts');
    expect(repository).toContain("rpc('get_internal_services'");
  });

  it('retorno de escrita de serviço nunca pede commission_rate', () => {
    const repository = read('services/serviceRepository.ts');
    const selects = repository.match(/\.select\('[^']*'\)/g) || [];
    expect(selects.length).toBeGreaterThan(0);
    for (const select of selects) {
      expect(select).not.toContain('commission_rate');
    }
  });

  it('carga do catálogo não usa Promise.all que esconde as duas listas', () => {
    const hook = read('hooks/useOwnerBarbershopCatalog.ts');
    expect(hook).toContain('Promise.allSettled');
    expect(hook).not.toContain('await Promise.all([');
  });
});
