const { ipcRenderer } = require('electron');
// Teruskan saluran mesin hitung ke halaman. Tidak ada fungsi sistem lain yang dibuka.
ipcRenderer.on('mesin', (e) => window.postMessage('mesin', window.location.origin, e.ports));
