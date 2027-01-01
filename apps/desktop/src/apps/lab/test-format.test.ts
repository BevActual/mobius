import { describe, expect, it } from 'vitest';
import { apart, besideBest, copyNames, headline, inOrder, modelName, NEW_TEST, oneAnswer, parseTest, writeTest, type TestResult } from './test-format';

const result = (id: string, right: number, memory: number, said: string[] = ['reply', 'later']): TestResult => ({ id, size: memory, right, asksRight: 0, aMinute: 20, memory, said });
const called = (id: string) => id;

describe('a page of Test', () => {
  it('is read as it was written, with what else it held', () => {
    const page = { models: ['a'], results: [result('a', 2, 5e9)], rest: { version: 1, job: 'mail', kind: 'test', mine: 7 } };
    expect(parseTest(writeTest(page))).toEqual(page);
    expect(parseTest(NEW_TEST)?.models).toEqual([]);
  });
  it('has its keys in the order the program writes them in', () => {
    expect([...NEW_TEST.matchAll(/^ {2}"(\w+)"/gm)].map((m) => m[1])).toEqual(['job', 'kind', 'models', 'results', 'version']);
  });
  it('is not a page of Look, nor what is no page at all', () => {
    expect(parseTest('{"text":"The sky is","changes":[]}')).toBeNull();
    expect(parseTest('no')).toBeNull();
    expect(parseTest('{"kind":"test","models":[3,"a"],"results":[null,{"id":"a","right":"x"}]}')).toMatchObject({ models: ['a'], results: [{ id: 'a', right: 0 }] });
  });
});

describe('what a model is called', () => {
  it('by its own name and how many bits its copy keeps', () => {
    expect(modelName('unsloth/Qwen3.5-9B-GGUF/Qwen3.5-9B-UD-Q4_K_XL.gguf')).toEqual({ name: 'Qwen3.5 9B', copy: '4-bit copy' });
    expect(modelName('C:\\models\\Gemma-4-4B-it-BF16-00001-of-00002.gguf')).toEqual({ name: 'Gemma 4 4B it', copy: '16-bit copy' });
    expect(modelName('/m/my-model.gguf')).toEqual({ name: 'my model', copy: '' });
  });
  it('by its letters too where two copies keep as many', () => {
    const names = copyNames(['a/M-9B-Q4_K_M.gguf', 'a/M-9B-Q4_K_S.gguf', 'a/M-9B-Q8_0.gguf']);
    expect(names.get('a/M-9B-Q4_K_S.gguf')?.whole).toBe('M 9B, 4-bit (Q4_K_S)');
    expect(names.get('a/M-9B-Q8_0.gguf')?.whole).toBe('M 9B, 8-bit');
  });
  it('with a model’s copies together, the largest first', () => {
    expect(inOrder([{ id: 'S-4B-Q8_0.gguf', size: 5 }, { id: 'M-9B-Q4_0.gguf', size: 6 }, { id: 'M-9B-Q8_0.gguf', size: 10 }]).map((m) => m.size)).toEqual([10, 6, 5]);
  });
});

describe('what a test says', () => {
  it('who got the most right', () => {
    expect(headline([result('a', 70, 1), result('b', 60, 1)], called)).toBe('a got the most right');
    expect(headline([result('a', 70, 1), result('b', 70, 1)], called)).toBe('Both got 70 right');
    expect(headline([result('a', 70, 1), result('b', 70, 1), result('c', 9, 1)], called)).toBe('a and b got the most right');
    expect(headline([{ ...result('a', 0, 1), message: 'no' }], called)).toBe('No model could do the test');
  });
  it('when one gave every mail the same answer', () => {
    expect(oneAnswer(result('a', 29, 1, Array(76).fill('reply')))).toBe('It put every mail in Reply, so it isn’t telling them apart.');
    expect(oneAnswer(result('a', 0, 1, Array(76).fill('')))).toBe('None of its answers could be used.');
    expect(oneAnswer(result('a', 30, 1, [...Array(75).fill('reply'), 'later']))).toBe('');
  });
  it('when a smaller one is as good as far as the test can tell', () => {
    const all = [result('big', 71, 9.9e9), result('small', 69, 6.8e9), result('tiny', 50, 3e9)];
    expect(besideBest(all[1]!, all, called)).toBe('So close to big that it could be chance, with 3.1 GB less memory.');
    expect(besideBest(all[0]!, all, called)).toBe('small came so close that it could be chance, and takes 3.1 GB less memory.');
    expect(besideBest(all[2]!, all, called)).toBe('21 fewer right than big.');
  });
  it('which mails models see differently', () => {
    const mails = [{ group: 'reply' }, { group: 'reply' }];
    expect(apart([result('a', 1, 1), result('b', 2, 1, ['reply', 'reply'])], mails)).toEqual([1]);
    expect(apart([result('a', 1, 1)], mails)).toEqual([1]);
  });
});
