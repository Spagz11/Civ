import { hash2 } from '../core/rng';
import type { RaceId } from '../world/races';

/** Syllables per race, so names sound like they belong to their people. */
const PARTS: Record<RaceId, { a: string[]; b: string[]; c: string[] }> = {
  human: { a: ['Al', 'Bran', 'Ced', 'Ed', 'Gar', 'Hal', 'Jor', 'Mar', 'Os', 'Rol', 'Wil', 'Ann', 'Bet', 'El', 'Mae', 'Ros'], b: ['', 'a', 'e', 'i', 'o'], c: ['ric', 'don', 'win', 'mund', 'wyn', 'ton', 'ard', 'na', 'th', 'ley', 'ric', 'sa'] },
  elf: { a: ['Ae', 'Cel', 'El', 'Fae', 'Gal', 'Ith', 'Lae', 'Mir', 'Nim', 'Syl', 'Thal', 'Yl'], b: ['a', 'e', 'i', 'ia', 'ae', 'o'], c: ['wen', 'dril', 'thas', 'riel', 'lor', 'nor', 'ion', 'ael', 'wyn', 'iel'] },
  dwarf: { a: ['Bal', 'Dur', 'Gim', 'Thor', 'Brom', 'Grun', 'Kar', 'Mor', 'Thra', 'Bof', 'Dag', 'Hild'], b: ['', 'a', 'i', 'o', 'u'], c: ['in', 'grim', 'dok', 'rik', 'nar', 'gar', 'li', 'dis', 'bur', 'ra'] },
  orc: { a: ['Gor', 'Thr', 'Mug', 'Kra', 'Urg', 'Zog', 'Grak', 'Bol', 'Nar', 'Shag', 'Dur', 'Rok'], b: ['', 'a', 'u', 'o'], c: ['ash', 'gul', 'nak', 'dush', 'rak', 'gob', 'thak', 'zug', 'mok', 'gash'] },
  goblin: { a: ['Sni', 'Grib', 'Nik', 'Zit', 'Snag', 'Pip', 'Wiz', 'Kip', 'Mog', 'Rat', 'Fiz', 'Gob'], b: ['', 'i', 'a', 'o'], c: ['kit', 'zle', 'nik', 'bit', 'gle', 'snik', 'wig', 'pop', 'nob', 'tch'] },
  ratkin: { a: ['Skr', 'Squ', 'Tik', 'Vre', 'Nib', 'Skri', 'Chit', 'Kre', 'Snit', 'Grit'], b: ['ee', 'i', 'a', 'ii'], c: ['tch', 'k', 'snik', 'rik', 'squee', 'tik', 'kit', 'nak', 'ch', 'rit'] },
  felari: { a: ['Mi', 'Pur', 'Sha', 'Tas', 'Rha', 'Lyn', 'Ka', 'Sa', 'Nyx', 'Ri', 'Mau', 'Za'], b: ['', 'a', 'i', 'e', 'ra'], c: ['ri', 'sha', 'rrin', 'mae', 'ka', 'lis', 'ssa', 'rra', 'nis', 'ya'] },
};

export function personName(race: RaceId, seed: number): string {
  const p = PARTS[race];
  const pick = (list: string[], k: number): string => list[Math.floor(hash2(seed, k, 4242) * list.length)];
  const name = pick(p.a, 1) + pick(p.b, 2) + pick(p.c, 3);
  return name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
}
