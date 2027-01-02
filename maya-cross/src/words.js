// What she says of an answer, without its marks: its first sentences; the rest is read in her window (Talk.spoken).
function spoken(text) {
  const plain = String(text)
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1').replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/__([^_\n]+)__/g, '$1')
    .replace(/(?<![\w*])\*([^*\n]+)\*(?![\w*])/g, '$1').replace(/`([^`\n]+)`/g, '$1').replace(/\n/g, ' ');
  if (plain.length <= 280) return plain;
  const start = plain.slice(0, 280);
  const end = Math.max(start.lastIndexOf('.'), start.lastIndexOf('!'), start.lastIndexOf('?'));
  return end >= 0 ? start.slice(0, end + 1) : start;
}

module.exports = { spoken };
