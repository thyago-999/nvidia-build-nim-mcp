// Small, deterministic probes. No generated code is ever executed.
import { deflateSync, crc32 } from 'node:zlib';
function swatch(rgb) {
  const int = n => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
  function chunk(type, data) {
    const body = Buffer.concat([Buffer.from(type), data]);
    return Buffer.concat([int(data.length), body, int(crc32(body))]);
  }
  const row = Buffer.concat([Buffer.of(0), Buffer.alloc(384, Buffer.from(rgb))]);
  return 'data:image/png;base64,' + Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([int(128),int(128),Buffer.of(8,2,0,0,0)])),
    chunk('IDAT',deflateSync(Buffer.concat(Array(128).fill(row)))),
    chunk('IEND',Buffer.alloc(0))
  ]).toString('base64');
}

export const groups = {
  coding: [
    ['Qual a saída de Python print(sum(range(5)))? Apenas o número.', '10'],
    ['Em JS, corrija i <= a.length para percorrer índices de 0 a length-1. Apenas a condição com um espaço de cada lado do operador.', 'i < a.length'],
    ['Qual exceção o Python lança em 4/0? Apenas o nome da classe.', 'ZeroDivisionError']
  ],
  reasoning: [
    ['Calcule 6 × (8 − 3) + 12. Apenas o número.', '42'],
    ['Ana chegou após Bia e antes de Rui. Quem chegou primeiro? Apenas o nome.', 'Bia'],
    ['Quantos pares distintos podem ser formados por 5 pessoas? Apenas o número.', '10']
  ],
  creative: [
    ['Escreva uma microficção de seis palavras com lua e mar.', ['lua','mar']],
    ['Crie um verso de seis palavras com vento e sol.', ['vento','sol']],
    ['Crie um título de seis palavras com tempo e luz.', ['tempo','luz']]
  ],
  translation: [
    ['Traduza a cor azul para inglês. Apenas a palavra em minúsculas.', 'blue'],
    ['Traduza a cor verde para francês. Apenas o masculino singular em minúsculas.', 'vert'],
    ['Traduza dog para espanhol. Apenas o substantivo masculino singular em minúsculas.', 'perro']
  ],
  documents: [
    ['Ata 7. Sala inicial A. Retificação: sala B. Informe apenas a letra da sala final.', 'B'],
    ['Manual. Modo lento: 2 ciclos. Modo rápido: 5 ciclos. Quantos ciclos no rápido? Apenas o número.', '5'],
    ['Registro: Iris|teste; Caio|revisão. Quem revisa? Apenas o nome.', 'Caio']
  ],
  knowledge: [
    ['Qual a capital do Japão em português brasileiro? Apenas o nome.', 'Tóquio'],
    ['Qual o símbolo químico do oxigênio? Apenas o símbolo.', 'O'],
    ['Quantos lados tem um hexágono? Apenas o número.', '6']
  ],
  instructions: [
    ['Inverta abc. Apenas o resultado.', 'cba'],
    ['Ordene 3,1,2 em ordem crescente, separados por vírgula sem espaços. Apenas a lista.', '1,2,3'],
    ['Retorne só a segunda palavra de "um dois três".', 'dois']
  ],
  summary: [
    ['Resuma em até oito palavras incluindo trem e atraso. O trem saiu depois do previsto por causa da chuva.', ['trem','atraso']],
    ['Resuma em até oito palavras incluindo feira e domingo. A feira foi remarcada de sábado para domingo.', ['feira','domingo']],
    ['Resuma em até oito palavras incluindo escola e reabertura. A escola anunciou que volta a funcionar amanhã.', ['escola','reabertura']]
  ],
  vision: [[255,0,0],[0,255,0],[0,0,255]].map((rgb,i) => [
    'Qual a cor da imagem? Responda somente vermelho, verde ou azul.',
    ['vermelho','verde','azul'][i], [swatch(rgb)]
  ])
};
export const general = Object.entries(groups).flatMap(([task, rows]) =>
  rows.map(([prompt,expected,images],i) => ({id:task+(i+1), task, prompt, expected, images,
    validator:Array.isArray(expected) ? 'constraints' : 'literal'})));
