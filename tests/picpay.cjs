const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(require.resolve('../index.html'), 'utf8');
const bloco = html.split('// Integração externa opcional.')[1].split('// Fim do controle PicPay')[0];
const { picPay, criar } = Function('//'+bloco+'\nreturn {picPay, criar: criarControlePicPay}')();
(async () => {
  let chamadas = 0;
  assert.equal(picPay.ativo, true);
  for (const controle of [criar({ativa:false}), criar(), criar({ativa:'true'})]) {
    assert.equal(controle.ativo, false);
    await controle.executar(() => chamadas++);
  }
  const teste = criar({ativa:true});
  assert.equal(await teste.executar(() => 42), 42);
  const pendente = teste.executar(signal => new Promise(resolve =>
    signal.addEventListener('abort', () => resolve(99))));
  teste.desativar();
  assert.equal(await pendente, undefined);
  await teste.executar(() => chamadas++);
  assert.equal(chamadas, 0);
  console.log('PicPay inativo por padrão e cancelamento OK');
})().catch(e => { console.error(e); process.exitCode = 1; });
