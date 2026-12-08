/**
 * signature.js - Módulo de Firma Digital Interactiva (Mobile Touch & Desktop Mouse)
 * Manejo de alta resolución (HiDPI/Retina), suavizado de trazo con curvas cuadráticas
 * y soporte nativo tanto para pantallas táctiles (touchstart, touchmove, touchend)
 * como para ratón de escritorio (mousedown, mousemove, mouseup).
 */

class SignaturePad {
  /**
   * @param {HTMLCanvasElement} canvas 
   * @param {HTMLElement} placeholder 
   * @param {Object} options 
   */
  constructor(canvas, placeholder, options = {}) {
    this.canvas = canvas;
    this.placeholder = placeholder;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true });

    this.strokeColor = options.strokeColor || '#1d4ed8'; // Azul institucional por defecto
    this.strokeWidth = options.strokeWidth || 2.6;

    this.isDrawing = false;
    this.hasDrawn = false;
    this.points = [];
    this.pixelRatio = 1;

    this.init();
  }

  init() {
    this.setupCanvasSize();
    this.bindEvents();

    window.addEventListener('resize', () => {
      this.handleResize();
    });
  }

  /**
   * Configura las dimensiones lógicas y físicas del lienzo para evitar pixelación
   */
  setupCanvasSize() {
    if (!this.canvas || !this.ctx) return;
    const rect = this.canvas.getBoundingClientRect();
    this.pixelRatio = Math.max(window.devicePixelRatio || 1, 1);

    const width = rect.width > 0 ? rect.width : 500;
    const height = rect.height > 0 ? rect.height : 220;

    this.canvas.width = Math.floor(width * this.pixelRatio);
    this.canvas.height = Math.floor(height * this.pixelRatio);

    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.scale(this.pixelRatio, this.pixelRatio);
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.ctx.strokeStyle = this.strokeColor;
    this.ctx.lineWidth = this.strokeWidth;
  }

  /**
   * Conserva el trazo existente durante un redimensionamiento
   */
  handleResize() {
    if (!this.hasDrawn) {
      this.setupCanvasSize();
      return;
    }

    const tempImage = new Image();
    const currentData = this.toDataURL();
    tempImage.src = currentData;
    tempImage.onload = () => {
      this.setupCanvasSize();
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        this.ctx.drawImage(tempImage, 0, 0, rect.width, rect.height);
      }
    };
  }

  /**
   * Inicia un nuevo trazo en las coordenadas del lienzo
   */
  startStroke(point) {
    const rect = this.canvas.getBoundingClientRect();
    if (!this.hasDrawn && rect.width > 0 && Math.abs(this.canvas.width - Math.floor(rect.width * this.pixelRatio)) > 4) {
      this.setupCanvasSize();
    }

    this.isDrawing = true;
    this.hasDrawn = true;
    this.points = [point];

    if (this.placeholder) {
      this.placeholder.style.opacity = '0';
    }

    this.ctx.beginPath();
    this.ctx.arc(point.x, point.y, this.strokeWidth / 2, 0, Math.PI * 2, true);
    this.ctx.fillStyle = this.strokeColor;
    this.ctx.fill();
  }

  /**
   * Continúa el trazo con interpolación cuadrática suave
   */
  moveStroke(point) {
    if (!this.isDrawing) return;

    this.points.push(point);

    if (this.points.length >= 3) {
      this.hasDrawn = true;
      const p1 = this.points[this.points.length - 2];
      const p2 = this.points[this.points.length - 1];
      const midPoint = {
        x: (p1.x + p2.x) / 2,
        y: (p1.y + p2.y) / 2
      };

      this.ctx.beginPath();
      this.ctx.strokeStyle = this.strokeColor;
      this.ctx.lineWidth = this.strokeWidth;
      this.ctx.lineCap = 'round';
      this.ctx.lineJoin = 'round';

      if (this.points.length === 3) {
        this.ctx.moveTo(this.points[0].x, this.points[0].y);
        this.ctx.quadraticCurveTo(p1.x, p1.y, midPoint.x, midPoint.y);
      } else {
        const prevMid = {
          x: (this.points[this.points.length - 3].x + p1.x) / 2,
          y: (this.points[this.points.length - 3].y + p1.y) / 2
        };
        this.ctx.moveTo(prevMid.x, prevMid.y);
        this.ctx.quadraticCurveTo(p1.x, p1.y, midPoint.x, midPoint.y);
      }
      this.ctx.stroke();
    } else if (this.points.length === 2) {
      this.hasDrawn = true;
      this.ctx.beginPath();
      this.ctx.strokeStyle = this.strokeColor;
      this.ctx.lineWidth = this.strokeWidth;
      this.ctx.lineCap = 'round';
      this.ctx.lineJoin = 'round';
      this.ctx.moveTo(this.points[0].x, this.points[0].y);
      this.ctx.lineTo(this.points[1].x, this.points[1].y);
      this.ctx.stroke();
    }
  }

  /**
   * Finaliza el trazo activo
   */
  endStroke() {
    if (!this.isDrawing) return;
    this.isDrawing = false;
    this.points = [];
  }

  /**
   * Vincula eventos táctiles nativos (móviles/tablets) y de ratón (escritorio/laptop)
   */
  bindEvents() {
    // 1. Eventos Táctiles Nativos para Celulares y Tablets (iOS / Android)
    this.canvas.addEventListener('touchstart', (e) => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      const touch = e.touches[0] || e.changedTouches[0];
      if (!touch) return;
      const point = this.getCanvasCoordinates(touch);
      this.startStroke(point);
    }, { passive: false });

    this.canvas.addEventListener('touchmove', (e) => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (!this.isDrawing) return;
      const touch = e.touches[0] || e.changedTouches[0];
      if (!touch) return;
      const point = this.getCanvasCoordinates(touch);
      this.moveStroke(point);
    }, { passive: false });

    const finishTouch = (e) => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      this.endStroke();
    };

    this.canvas.addEventListener('touchend', finishTouch, { passive: false });
    this.canvas.addEventListener('touchcancel', finishTouch, { passive: false });

    // 2. Eventos de Ratón para Escritorio y Laptop
    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return; // Solo clic izquierdo
      if (e.cancelable) e.preventDefault();
      const point = this.getCanvasCoordinates(e);
      this.startStroke(point);
    });

    this.canvas.addEventListener('mousemove', (e) => {
      if (!this.isDrawing) return;
      if (e.cancelable) e.preventDefault();
      const point = this.getCanvasCoordinates(e);
      this.moveStroke(point);
    });

    this.canvas.addEventListener('mouseup', () => {
      this.endStroke();
    });

    this.canvas.addEventListener('mouseleave', () => {
      this.endStroke();
    });

    window.addEventListener('mouseup', () => {
      if (this.isDrawing) this.endStroke();
    });
  }

  /**
   * Obtiene las coordenadas relativas del lienzo considerando el scroll, zoom y subpíxeles
   */
  getCanvasCoordinates(eventOrTouch) {
    const rect = this.canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? (this.canvas.width / this.pixelRatio) / rect.width : 1;
    const scaleY = rect.height > 0 ? (this.canvas.height / this.pixelRatio) / rect.height : 1;
    return {
      x: (eventOrTouch.clientX - rect.left) * scaleX,
      y: (eventOrTouch.clientY - rect.top) * scaleY
    };
  }

  /**
   * Cambia el color de la tinta (ej. azul o negro)
   */
  setStrokeColor(color) {
    this.strokeColor = color;
    if (this.ctx) {
      this.ctx.strokeStyle = color;
    }
  }

  /**
   * Limpia el lienzo y restablece el estado
   */
  clear() {
    if (!this.ctx || !this.canvas) return;
    this.ctx.save();
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.restore();

    this.hasDrawn = false;
    this.points = [];

    if (this.placeholder) {
      this.placeholder.style.opacity = '1';
    }
  }

  /**
   * Valida si el lienzo está en blanco
   */
  isEmpty() {
    if (!this.hasDrawn) return true;

    try {
      const pixelBuffer = new Uint32Array(
        this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height).data.buffer
      );
      return !pixelBuffer.some(color => color !== 0);
    } catch (e) {
      return !this.hasDrawn;
    }
  }

  /**
   * Exporta la firma a DataURL (PNG) con fondo transparente
   */
  toDataURL(type = 'image/png') {
    return this.canvas.toDataURL(type);
  }

  /**
   * Exporta la firma recortando el espacio vacío (bounding box)
   */
  toTrimmedDataURL() {
    if (this.isEmpty()) return null;

    try {
      const width = this.canvas.width;
      const height = this.canvas.height;
      const imgData = this.ctx.getImageData(0, 0, width, height);
      const data = imgData.data;

      let minX = width;
      let minY = height;
      let maxX = 0;
      let maxY = 0;

      let found = false;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const alpha = data[(y * width + x) * 4 + 3];
          if (alpha > 10) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            found = true;
          }
        }
      }

      if (!found) return this.toDataURL();

      const padding = Math.floor(10 * this.pixelRatio);
      minX = Math.max(0, minX - padding);
      minY = Math.max(0, minY - padding);
      maxX = Math.min(width, maxX + padding);
      maxY = Math.min(height, maxY + padding);

      const trimmedWidth = maxX - minX;
      const trimmedHeight = maxY - minY;

      if (trimmedWidth <= 0 || trimmedHeight <= 0) return this.toDataURL();

      const trimmedCanvas = document.createElement('canvas');
      trimmedCanvas.width = trimmedWidth;
      trimmedCanvas.height = trimmedHeight;
      const trimmedCtx = trimmedCanvas.getContext('2d');

      trimmedCtx.drawImage(
        this.canvas,
        minX, minY, trimmedWidth, trimmedHeight,
        0, 0, trimmedWidth, trimmedHeight
      );

      return trimmedCanvas.toDataURL('image/png');
    } catch (e) {
      return this.toDataURL();
    }
  }

  /**
   * Genera una versión ultra-compacta de la firma (< 1.6 KB en Base64)
   * mediante recorte inteligente y cuantización de canal alfa para transmisión instantánea en una sola petición HTTP POST.
   */
  toCloudCompactDataURL(maxChars = 1650) {
    if (this.isEmpty()) return null;

    try {
      const width = this.canvas.width;
      const height = this.canvas.height;
      const imgData = this.ctx.getImageData(0, 0, width, height);
      const data = imgData.data;

      let minX = width, minY = height, maxX = 0, maxY = 0;
      let found = false;

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const alpha = data[(y * width + x) * 4 + 3];
          if (alpha > 15) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            found = true;
          }
        }
      }

      if (!found) return this.toDataURL();

      const pad = Math.floor(6 * this.pixelRatio);
      minX = Math.max(0, minX - pad);
      minY = Math.max(0, minY - pad);
      maxX = Math.min(width, maxX + pad);
      maxY = Math.min(height, maxY + pad);

      const srcW = Math.max(1, maxX - minX);
      const srcH = Math.max(1, maxY - minY);

      // Color RGB uniforme según el color de tinta elegido
      const isBlack = this.strokeColor === '#0f172a' || this.strokeColor === '#000000';
      const rCol = isBlack ? 15 : 29;
      const gCol = isBlack ? 23 : 78;
      const bCol = isBlack ? 42 : 216;

      const scales = [
        { maxW: 150, maxH: 54 },
        { maxW: 125, maxH: 45 },
        { maxW: 105, maxH: 38 },
        { maxW: 88, maxH: 32 }
      ];

      let resultUrl = '';
      for (const dim of scales) {
        const ratio = Math.min(dim.maxW / srcW, dim.maxH / srcH, 1);
        const dstW = Math.max(16, Math.round(srcW * ratio));
        const dstH = Math.max(12, Math.round(srcH * ratio));

        const offCanvas = document.createElement('canvas');
        offCanvas.width = dstW;
        offCanvas.height = dstH;
        const offCtx = offCanvas.getContext('2d', { willReadFrequently: true });

        offCtx.drawImage(this.canvas, minX, minY, srcW, srcH, 0, 0, dstW, dstH);

        // Cuantizar niveles de alfa a 1 bit (0 o 255) para máxima compresión DEFLATE del PNG
        const outImg = offCtx.getImageData(0, 0, dstW, dstH);
        const p = outImg.data;
        for (let i = 0; i < p.length; i += 4) {
          const a = p[i + 3];
          if (a < 50) {
            p[i] = 0; p[i + 1] = 0; p[i + 2] = 0; p[i + 3] = 0;
          } else {
            p[i] = rCol;
            p[i + 1] = gCol;
            p[i + 2] = bCol;
            p[i + 3] = 255;
          }
        }
        offCtx.putImageData(outImg, 0, 0);

        resultUrl = offCanvas.toDataURL('image/png');
        if (resultUrl.length <= maxChars) {
          return resultUrl;
        }
      }

      return resultUrl;
    } catch (e) {
      return this.toTrimmedDataURL();
    }
  }
}

window.SignaturePad = SignaturePad;
