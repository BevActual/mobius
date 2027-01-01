/** Model files as they are called in Mobius: in Lab, in Settings and wherever one is named. */
const QUANT = /[-_.](?:UD[-_])?((?:IQ|Q|TQ)(\d+)(?:_[A-Z0-9]+)*|(?:BF|FP?)(16|32))$/i;
/** A model's file as it is called here: the model, and how many bits its copy keeps of each number. */
export function modelName(id: string): { name: string; copy: string } {
  const file = (id.split(/[\\/]/).pop() ?? id).replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/, ''), found = QUANT.exec(file);
  const name = (found ? file.slice(0, found.index) : file).replace(/[-_]+/g, ' ').trim(), bits = found?.[2] ?? found?.[3];
  return { name: name || file, copy: bits ? `${bits}-bit copy` : '' };
}
/** What tells one copy from another where two keep as many bits: the letters after the number. */
export function copyNames(ids: readonly string[]): Map<string, { name: string; copy: string; whole: string }> {
  const named = ids.map((id) => ({ id, ...modelName(id) }));
  return new Map(named.map(({ id, name, copy }) => {
    const twin = named.some((n) => n.id !== id && n.name === name && n.copy === copy);
    const letters = twin ? QUANT.exec((id.split(/[\\/]/).pop() ?? id).replace(/\.gguf$/i, '').replace(/-\d{5}-of-\d{5}$/, ''))?.[0].slice(1) : undefined;
    const full = letters ? `${copy} (${letters})` : copy;
    return [id, { name, copy: full, whole: full ? `${name}, ${full.replace(' copy', '')}` : name }];
  }));
}
