export async function contentHash(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

// Only execution resources are replaced; user input and adapter responses remain verbatim.
export async function packTurn(turn: any) {
  const value = structuredClone(turn);
  const blobs = new Map<string, string>();
  for (const owner of [...(value.result?.matches ?? []), ...(value.solutionAnswers ?? [])]) {
    if (!owner.execution) continue;
    for (const field of ['source', 'solutionSources', 'prompts', 'businessTerms']) {
      const resource = owner.execution[field];
      if (!resource || typeof resource !== 'object') continue;
      const text = JSON.stringify(resource);
      const hash = await contentHash(text);
      blobs.set(hash, text);
      owner.execution[field] = { $snapshot: hash };
    }
  }
  const text = JSON.stringify(value), hash = await contentHash(text);
  blobs.set(hash, text);
  return { hash, blobs };
}

export async function unpackTurn(turn: any, read: (hash: string) => Promise<any>) {
  const value = structuredClone(turn);
  for (const owner of [...(value.result?.matches ?? []), ...(value.solutionAnswers ?? [])]) {
    if (!owner.execution) continue;
    for (const field of ['source', 'solutionSources', 'prompts', 'businessTerms']) {
      const reference = owner.execution[field];
      if (reference && typeof reference.$snapshot === 'string' && Object.keys(reference).length === 1) owner.execution[field] = structuredClone(await read(reference.$snapshot));
    }
  }
  return value;
}
