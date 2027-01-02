// Maya's own app on Windows and Linux.
const { app } = require('electron');

app.whenReady().then(() => app.quit());
