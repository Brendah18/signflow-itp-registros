import http.server
import socketserver
import json
import os
import sys
from urllib.parse import urlparse

PORT = 8000
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_FILE = os.path.join(BASE_DIR, 'registros_db.json')

class SignFlowHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # Evitar problemas de caché al recargar en teléfonos celulares y habilitar CORS universal
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        self.send_header('Pragma', 'no-cache')
        self.send_header('Expires', '0')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization, apikey, X-Requested-With')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        clean_path = parsed.path

        # Endpoint para obtener listas y registros sincronizados por Wi-Fi
        if clean_path.startswith('/api/datos'):
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            data = {'listas': [], 'registros': []}
            if os.path.exists(DB_FILE):
                try:
                    with open(DB_FILE, 'r', encoding='utf-8') as f:
                        data = json.load(f)
                except Exception:
                    pass
            self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))
            return

        # Reescritura SPA para rutas limpias como /registro/:id o /admin
        if clean_path.startswith('/registro/') or clean_path == '/admin' or clean_path == '/admin/':
            self.path = '/index.html'
            return super().do_GET()

        # Si el archivo físico no existe y no tiene extensión estática, servir index.html (SPA fallback)
        local_file = os.path.join(BASE_DIR, clean_path.lstrip('/'))
        if clean_path != '/' and not os.path.exists(local_file) and '.' not in os.path.basename(clean_path):
            self.path = '/index.html'

        return super().do_GET()

    def do_POST(self):
        # Endpoint para recibir registros desde teléfonos celulares
        if self.path.startswith('/api/registro'):
            length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(length).decode('utf-8')
            try:
                new_record = json.loads(body)
                data = {'listas': [], 'registros': []}
                if os.path.exists(DB_FILE):
                    try:
                        with open(DB_FILE, 'r', encoding='utf-8') as f:
                            data = json.load(f)
                    except Exception:
                        pass

                registros = data.setdefault('registros', [])
                if not any(r.get('id') == new_record.get('id') for r in registros):
                    registros.insert(0, new_record)
                    with open(DB_FILE, 'w', encoding='utf-8') as f:
                        json.dump(data, f, ensure_ascii=False, indent=2)

                self.send_response(200)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.end_headers()
                self.wfile.write(b'{"status":"ok"}')
            except Exception as e:
                self.send_response(500)
                self.end_headers()
                self.wfile.write(str(e).encode('utf-8'))
            return

        # Endpoint para sincronizar listas creadas en el admin
        if self.path.startswith('/api/listas'):
            length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(length).decode('utf-8')
            try:
                lists = json.loads(body)
                data = {'listas': [], 'registros': []}
                if os.path.exists(DB_FILE):
                    try:
                        with open(DB_FILE, 'r', encoding='utf-8') as f:
                            data = json.load(f)
                    except Exception:
                        pass

                data['listas'] = lists
                with open(DB_FILE, 'w', encoding='utf-8') as f:
                    json.dump(data, f, ensure_ascii=False, indent=2)

                self.send_response(200)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.end_headers()
                self.wfile.write(b'{"status":"ok"}')
            except Exception:
                self.send_response(500)
                self.end_headers()
            return

        super().do_POST()

if __name__ == '__main__':
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer(('0.0.0.0', PORT), SignFlowHandler) as httpd:
        print(f"Servidor SignFlow Pro activo en puerto {PORT} (con soporte SPA /registro/:id y CORS)")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServidor detenido.")
            sys.exit(0)
