# Share ProjectHub With Friends

## Same Wi-Fi or local network

Share this address:

`http://192.168.0.108:8080`

The friend's phone or PC must:

1. Be connected to the same Wi-Fi/LAN network.
2. Use the address above in a browser.
3. Keep this PC running and connected.

If Windows Firewall blocks the address:

1. Open Windows Security → Firewall & network protection.
2. Choose Allow an app through firewall.
3. Allow Node.js / `node.exe` on Private networks.

## Internet sharing

Sharing this LAN address outside the same network will not work. For worldwide access, deploy the backend and frontend to a public host such as Vercel, Render, or Azure, and use a MySQL database hosted in the cloud.
