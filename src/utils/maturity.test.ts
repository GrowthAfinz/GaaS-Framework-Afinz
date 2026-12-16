import { describe, expect, it } from 'vitest';
import { maturityStatus, maturityWindowDays, summarizeMaturity } from './maturity';

const hoje = new Date('2026-12-16T12:00:00');
const dias = (n: number) => new Date(hoje.getTime() - n * 86400000);

describe('maturidade', () => {
  it('usa 30 dias para e-mail e 15 para os demais canais', () => {
    expect(maturityWindowDays('E-mail')).toBe(30);
    expect(maturityWindowDays('WhatsApp')).toBe(15);
    expect(maturityWindowDays('SMS')).toBe(15);
  });
  it('marca em maturação dentro da janela e madura depois', () => {
    expect(maturityStatus(dias(10), 'WhatsApp', hoje)).toBe('em_maturacao');
    expect(maturityStatus(dias(15), 'WhatsApp', hoje)).toBe('madura');
    expect(maturityStatus(dias(20), 'E-mail', hoje)).toBe('em_maturacao');
    expect(maturityStatus(undefined, 'SMS', hoje)).toBe('madura');
  });
  it('resume o recorte com a data em que tudo amadurece', () => {
    const r = summarizeMaturity([
      { dataDisparo: dias(40), canal: 'E-mail' },
      { dataDisparo: dias(5), canal: 'SMS' },
      { dataDisparo: dias(2), canal: 'E-mail' },
    ], hoje);
    expect(r.total).toBe(3);
    expect(r.emMaturacao).toBe(2);
    expect(r.maduroEm?.toISOString().slice(0, 10)).toBe('2027-01-13');
  });
});
