type Frame = { keys: Set<string>; key: string } | { index: number };

function objectPath(stack: readonly Frame[]): string {
  const parts: string[] = [];
  for (const frame of stack.slice(0, -1)) {
    if ('index' in frame) parts.push('[' + frame.index + ']');
    else if (/^[A-Za-z0-9_]+$/.test(frame.key)) parts.push((parts.length ? '.' : '') + frame.key);
    else parts.push('[' + JSON.stringify(frame.key) + ']');
  }
  return parts.join('') || 'document';
}

/**
 * Scan size-checked JSON without recursion. JSON.parse remains the syntax
 * authority. Only quoted tokens followed by a colon name object members.
 */
export function duplicateObjectPath(json: string): string | undefined {
  const stack: Frame[] = [];
  for (let cursor = 0; cursor < json.length; cursor++) {
    const frame = stack.at(-1);
    switch (json[cursor]) {
      case '{': stack.push({ keys: new Set(), key: '' }); break;
      case '[': stack.push({ index: 0 }); break;
      case '}':
      case ']': stack.pop(); break;
      case ',':
        if (frame && 'index' in frame) frame.index++;
        break;
      case '"': {
        const start = cursor++;
        let escaped = false;
        while (cursor < json.length && json[cursor] !== '"') {
          if (json[cursor] === '\\') {
            escaped = true;
            cursor++;
          }
          cursor++;
        }
        if (!frame || !('keys' in frame) || cursor >= json.length) break;
        let next = cursor + 1;
        while (json[next] === ' ' || json[next] === '\n' || json[next] === '\r' || json[next] === '\t') next++;
        if (json[next] !== ':') break;
        const key: string = escaped ? JSON.parse(json.slice(start, cursor + 1)) : json.slice(start + 1, cursor);
        if (frame.keys.has(key)) return objectPath(stack);
        frame.keys.add(key);
        frame.key = key;
        break;
      }
    }
  }
}
