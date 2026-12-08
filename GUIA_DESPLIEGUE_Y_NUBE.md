# Guía Rápida: Despliegue en la Nube y Base de Datos en Tiempo Real

Esta guía explica en sencillos pasos cómo tener tu aplicación accesible desde cualquier lugar del mundo con un **link público gratuito** (en Vercel o Netlify) y conectada a una **base de datos en la nube (Supabase)** para sincronizar firmas en tiempo real desde teléfonos celulares.

---

## Parte 1: Base de Datos Gratuita en Supabase (2 Minutos)

Supabase te ofrece una base de datos PostgreSQL en la nube con WebSockets en tiempo real sin costo.

1. **Crea tu cuenta:**
   - Ve a [supabase.com](https://supabase.com) e inicia sesión (puedes usar tu cuenta de GitHub o Google).
2. **Crea un nuevo proyecto:**
   - Haz clic en **"New project"**.
   - Elige un nombre (ej. `registro-firmas`), define una contraseña segura y selecciona una región cercana (ej. *US East* o *Central*).
   - Haz clic en **"Create new project"**.
3. **Crea la tabla de registros:**
   - En el menú lateral izquierdo de Supabase, entra a **"SQL Editor"** (icono de terminal/código).
   - Haz clic en **"New query"**.
   - Abre el archivo `schema.sql` de este proyecto, copia todo su contenido, pégalo en el editor de Supabase y presiona el botón verde **"Run"**.
   - ¡Listo! La tabla `registros` y la sincronización en tiempo real ya están activas.
4. **Obtén tus credenciales:**
   - En Supabase, ve a **Project Settings** (icono de engranaje abajo a la izquierda) > **API**.
   - Copia dos datos:
     - **Project URL** (ejemplo: `https://xyzabcdef.supabase.co`)
     - **Project API Keys -> `anon` / `public`** (clave larga que empieza con `eyJ...`)
5. **Conéctalo en tu aplicación:**
   - Abre tu aplicación web, haz clic en el botón superior **"Modo Local / Conectar Nube"**.
   - Pega tu **Project URL** y tu **Anon Key**.
   - Haz clic en **"Probar y Conectar"**. El indicador cambiará a **🟢 Nube Conectada (Tiempo Real)**.

---

## Parte 2: Despliegue con Enlace Público Global (Vercel o Netlify)

Para que cualquier persona pueda escanear el Código QR desde su celular fuera de tu red Wi-Fi, aloja la página en un enlace público:

### Opción A: Despliegue en Vercel (Recomendado, 1 Minuto)

1. Entra a [vercel.com](https://vercel.com) e inicia sesión con GitHub o email.
2. Puedes desplegar de dos formas:
   - **Forma 1 (Arrastrar carpeta):** Si usas la CLI de Vercel en terminal:
     ```bash
     npx vercel
     ```
   - **Forma 2 (Desde GitHub):** Sube los archivos de esta carpeta a un repositorio de GitHub (público o privado).
   - En Vercel haz clic en **"Add New Project"** e importa tu repositorio.
   - Vercel detectará automáticamente `vercel.json` y `index.html`.
   - Haz clic en **"Deploy"**.
3. En menos de 30 segundos tendrás un enlace público como:
   ```text
   https://registro-firmas.vercel.app
   ```
4. El Código QR y el botón "Copiar Enlace" de tu aplicación detectarán automáticamente este enlace público.

---

### Opción B: Despliegue en Netlify (Arrastrar y Soltar)

1. Entra a [netlify.com](https://www.netlify.com).
2. En tu panel principal, ve a la sección **"Sites"** y busca el recuadro **"Drag and drop your site output folder here"**.
3. Arrastra directamente la carpeta `registros` completa a ese recuadro.
4. En 5 segundos tendrás una URL pública activa (ej. `https://mi-evento-firmas.netlify.app`).

---

## ¿Cómo funciona el flujo completo durante un evento?

```
[Proyector o Cartel en el Evento]
        │
        ▼ (Muestra el Código QR)
┌──────────────────────┐
│  Teléfono Celular    │ ───► Abre https://tu-sitio.vercel.app?modo=registro
│  del Asistente       │       Llena Nombre, Carrera, Matrícula y Firma con el dedo
└──────────────────────┘
        │
        ▼ Guarda en Supabase (Nube)
┌──────────────────────┐
│  Computadora Central │ ───► Recibe el registro EN VIVO por WebSocket
│  de los Organizadores│       Aparece en la tabla instantáneamente sin recargar
└──────────────────────┘
```
