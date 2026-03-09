function extractCommands(helpText) {
  const lines = String(helpText || '').split(/\r?\n/);
  const commands = new Set();
  let inSection = false;

  for (const line of lines) {
    if (!inSection) {
      if (/^\s*commands?\s*:/i.test(line)) {
        inSection = true;
      }
      continue;
    }

    if (!line.trim()) break;
    const match = line.trim().match(/^([a-z0-9:-]+)/i);
    if (match) commands.add(match[1]);
  }

  return commands;
}

function buildRepairCommand(commands, helpText, doctorHelpText) {
  const has = (name) => (
    commands.size > 0
      ? commands.has(name)
      : new RegExp(`\\b${name}\\b`, 'i').test(helpText)
  );

  if (has('repair')) return { args: ['repair'], label: 'repair' };
  if (has('fix')) return { args: ['fix'], label: 'fix' };

  if (has('doctor')) {
    const supportsRepair = /--repair\b/i.test(String(doctorHelpText || ''));
    return {
      args: supportsRepair ? ['doctor', '--repair'] : ['doctor'],
      label: supportsRepair ? 'doctor --repair' : 'doctor'
    };
  }

  return { args: [], label: 'repair', unknown: true, commands: Array.from(commands) };
}

module.exports = {
  extractCommands,
  buildRepairCommand
};
