# SignFlow Pro • Sistema Multi-Evento de Firmas Digitales con Gestión de Roles

Una plataforma web interactiva, moderna y responsiva evolucionada para la gestión **Multi-Lista y Multi-Evento** con control de **Roles (Administrador y Usuario)**, códigos QR exclusivos por evento, exportaciones aisladas y persistencia relacional en tiempo real en la nube con **Supabase**.

---

## 🌟 Arquitectura de Roles y Vistas

### 1. Panel de Administración (`#admin` o `?admin=true`)
- **Protección por PIN de Seguridad:** Acceso restringido para organizadores (PIN predeterminado: `admin123`, personalizable desde el panel).
- **Gestión Multi-Lista Completa (CRUD):**
  - Crear nuevas listas independientes (ej. *"Taller de Robótica"*, *"Día de la Cultura"*, *"Conferencia Magna"*).
  - Cada lista cuenta con su propio **Título Principal**, **Subtítulo/Ubicación** y un **Slug / ID de Enlace Único** (ej. `?lista=taller-robotica-2026`).
  - Editar y eliminar listas con borrado en cascada.
- **Códigos QR Exclusivos por Evento:**
  - Cada evento genera su propio código QR que dirige a los participantes a su formulario específico.
  - Generador local instantáneo sin dependencias externas (usa `qrcode.min.js`).
  - Botón para **Copiar Enlace Directo**, **Descargar Póster QR en PNG** (con el título del evento) y **Compartir por WhatsApp**.
- **Auditoría y Exportación Aislada por Evento:**
  - Haz clic en **"Ver Registros"** en cualquier tarjeta para abrir la tabla exclusiva de asistentes de ese evento.
  - **Exportar a PDF:** Documento horizontal formal con título, subtítulo del evento y las firmas autógrafas incrustadas.
  - **Exportar a Excel (.xlsx) y CSV:** Hoja de cálculo con metadatos del evento y codificación UTF-8 con BOM.
  - Búsqueda en vivo por nombre, carrera o número de control.

---

### 2. Vista Pública del Usuario / Asistente (`?lista=:id` o `#registro/:id`)
- **Acceso por Enlace Único o QR:** Los participantes escanean el código QR en la entrada o abren el enlace en su teléfono móvil.
- **Encabezado Dinámico:** Muestra única y exclusivamente el título y subtítulo del evento correspondiente.
- **Formulario de Captura Rápida:**
  - **Nombre Completo** (obligatorio).
  - **Carrera / Área** (con lista de sugerencias autocompletables o escritura libre).
  - **Número de Control / Matrícula** (con transformación automática a mayúsculas).
  - **Lienzo de Firma Digital (Canvas):**
    - Optimizado para pantallas táctiles (`touch-action: none` para no desplazar la pantalla).
    - Trazo de curvatura suave cuadrática y escalado Retina/HiDPI.
    - Selector de color de tinta (Azul y Negro).
    - Botón **"Limpiar Firma"** y validación obligatoria contra lienzos en blanco.
- **Confirmación Inmediata:** Al enviar, muestra una tarjeta de éxito con los datos del participante y el botón *"Registrar a otra persona"*, ideal para recepciones rápidas.

---

### 3. Base de Datos Relacional en la Nube (Supabase) & Modo Local
- **Estructura Relacional:**
  - **Tabla `public.listas`:** `id` (PK), `titulo`, `subtitulo`, `activa`, `timestamp`, `created_at`.
  - **Tabla `public.registros`:** `id` (PK), `lista_id` (FK ON DELETE CASCADE), `nombre`, `carrera`, `num_control`, `firma`, `fecha_hora`, `timestamp`, `created_at`.
- **Sincronización en Tiempo Real (WebSockets):** Si un asistente firma desde su teléfono en cualquier red Wi-Fi o datos 4G/5G, su registro aparece inmediatamente en el panel del administrador sin recargar.
- **Modo Offline Resiliente:** Si no se configura Supabase o se cae la conexión, el sistema guarda todo en `localStorage`.

---

## 📂 Archivos del Proyecto

```text
registros/
├── index.html                  # Interfaz SPA con vistas de Administrador y Asistente
├── app.js                      # Lógica de roles, enrutador, gestión multi-lista y QR
├── cloud.js                    # Cliente relacional Supabase con Realtime para listas y registros
├── signature.js                # Módulo de firma táctil e interpolación de curvas
├── export.js                   # Generador de PDF con firmas, Excel y CSV por lista
├── schema.sql                  # Script SQL relacional para Supabase (tablas listas y registros)
├── qrcode.min.js               # Librería ligera local para generación instantánea de QR
├── iniciar_servidor.bat        # Lanzador para pruebas locales en red Wi-Fi
├── vercel.json                 # Despliegue en Vercel
├── netlify.toml                # Despliegue en Netlify
├── GUIA_DESPLIEGUE_Y_NUBE.md   # Guía paso a paso para Supabase y link público
└── README.md                   # Documentación general
```

---

## 🚀 Cómo Probar el Sistema Multi-Evento

### 1. Entrar como Administrador
1. Abre [**`index.html`**](file:///c:/Users/brend/OneDrive/Documentos/Servicio%20Social/registros/index.html) o navega a `http://localhost:8000#admin`.
2. Ingresa el PIN predeterminado: **`admin123`**.
3. Verás el catálogo de eventos de muestra creados (*Taller de Robótica*, *Día de la Cultura*, *Conferencia Magna*).
4. Crea una nueva lista con el botón **"+ Crear Nueva Lista"** o haz clic en **"Código QR"** en cualquiera de ellas.

### 2. Entrar como Asistente a un Evento
- Haz clic en **"Código QR"** de cualquier lista en el panel de admin y pulsa el botón *"Copiar Link"* o escanea el código con tu celular.
- O abre directamente una URL como:
  ```text
  http://192.168.1.27:8000/index.html?lista=taller-robotica-2026
  ```
- Verás únicamente el formulario y el título correspondiente a ese evento particular.
