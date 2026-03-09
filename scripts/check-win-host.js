if (process.platform !== 'win32') {
  console.error('该命令仅支持在 Windows 主机上构建 NSIS 安装包。请在 Windows CI/机器上执行。');
  process.exit(1);
}

console.log('Windows 主机检查通过。');
