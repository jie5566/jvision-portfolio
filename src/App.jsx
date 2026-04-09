import React, { useState, useEffect, useRef } from "react";

/**
 * JVISION PORTFOLIO
 * An infinite-scrolling, 3D-cascading portfolio.
 * * Ultimate Feature: Custom WebGL Fluid Ripple Shader based on cursor velocity.
 * * Architecture Fix: Lazy-loaded WebGL Contexts to bypass browser limits.
 * * Upgrade: Contact Page now uses a dedicated full-screen WebGL Shader for massive physical water drop distortion.
 */

// --- INTERNAL WEBGL ENGINE FOR PORTFOLIO CARDS ---
const WebGLCanvasEngine = ({ src, onClick, onRippleStateChange }) => {
  const canvasRef = useRef(null);
  const glRef = useRef(null);
  const ripplesRef = useRef([]);
  const isRunningRef = useRef(false);
  const isRipplingRef = useRef(false);
  const lastMouseRef = useRef({ x: 0, y: 0 });
  const interactionRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;

    const gl = canvas.getContext("webgl", {
      premultipliedAlpha: false,
      alpha: true,
    });
    if (!gl) return;

    glRef.current = gl;
    gl.viewport(0, 0, canvas.width, canvas.height);

    const vsSource = `
      attribute vec2 a_position;
      attribute vec2 a_texCoord;
      varying vec2 v_texCoord;
      void main() {
        gl_Position = vec4(a_position, 0.0, 1.0);
        v_texCoord = a_texCoord;
      }
    `;

    const fsSource = `
      precision mediump float;
      uniform sampler2D u_image;
      uniform vec4 u_ripples[20]; 
      uniform int u_rippleCount;
      uniform float u_aspect;
      varying vec2 v_texCoord;

      void main() {
        vec2 uv = v_texCoord;
        vec2 offset = vec2(0.0);
        float clickBrightness = 0.0;

        for(int i = 0; i < 20; i++) {
          if (i >= u_rippleCount) break;

          vec2 center = u_ripples[i].xy;
          float time = u_ripples[i].z;
          float intensity = u_ripples[i].w;

          vec2 p = uv - center;
          p.x *= u_aspect; 

          float dist = length(p);

          float isClick = step(2.0, intensity); 
          float speed = mix(0.8, 1.1, isClick);
          float radius = time * speed;
          float width = mix(0.04 + time * 0.03, 0.3 + time * 0.15, isClick); 
          float waveFreq = mix(45.0, 10.0, isClick); 

          float mask = smoothstep(width, 0.0, abs(dist - radius));
          float wave = sin((dist - radius) * waveFreq);
          float decay = mix(max(0.0, 1.0 - time / 2.0), max(0.0, 1.0 - time / 1.5), isClick);
          float strength = mix(0.03, 0.25, isClick); 

          if (dist > 0.0) {
             offset += normalize(p) * wave * mask * decay * intensity * strength;
             clickBrightness += mask * max(0.0, wave) * isClick * decay * 0.4;
          }
        }

        vec2 finalUV = clamp(uv + offset, 0.0, 1.0);
        vec4 color = texture2D(u_image, finalUV);
        color.rgb += clickBrightness; 
        gl_FragColor = color;
      }
    `;

    const createShader = (gl, type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };

    const vertexShader = createShader(gl, gl.VERTEX_SHADER, vsSource);
    const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fsSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.useProgram(program);

    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const posLoc = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const texCoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]),
      gl.STATIC_DRAW
    );
    const texLoc = gl.getAttribLocation(program, "a_texCoord");
    gl.enableVertexAttribArray(texLoc);
    gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.src = src;

    let animationFrameId;
    let lastTime = performance.now();

    const drawScene = () => {
      const currentTime = performance.now();
      const dt = (currentTime - lastTime) / 1000;
      lastTime = currentTime;

      const activeRipples = [];
      for (let r of ripplesRef.current) {
        r.time += dt;
        if (r.time < 2.0) activeRipples.push(r);
      }
      ripplesRef.current = activeRipples;

      const hasRipples = activeRipples.length > 0;
      if (hasRipples !== isRipplingRef.current) {
        isRipplingRef.current = hasRipples;
        if (onRippleStateChange) onRippleStateChange(hasRipples);
      }

      const ripplesData = new Float32Array(80);
      activeRipples.forEach((r, i) => {
        ripplesData[i * 4 + 0] = r.x;
        ripplesData[i * 4 + 1] = r.y;
        ripplesData[i * 4 + 2] = r.time;
        ripplesData[i * 4 + 3] = r.intensity;
      });

      gl.uniform4fv(uRipplesLoc, ripplesData);
      gl.uniform1i(uCountLoc, activeRipples.length);

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      if (hasRipples) {
        animationFrameId = requestAnimationFrame(drawScene);
      } else {
        isRunningRef.current = false;
      }
    };

    const uRipplesLoc = gl.getUniformLocation(program, "u_ripples");
    const uCountLoc = gl.getUniformLocation(program, "u_rippleCount");
    const uAspectLoc = gl.getUniformLocation(program, "u_aspect");
    gl.uniform1f(uAspectLoc, canvas.width / canvas.height);

    image.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        image
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      drawScene();
    };

    const startLoop = () => {
      if (!isRunningRef.current) {
        isRunningRef.current = true;
        lastTime = performance.now();
        animationFrameId = requestAnimationFrame(drawScene);
      }
    };

    interactionRef.current = (x, y, isClick = false) => {
      const rect = canvas.getBoundingClientRect();
      const uvX = x / rect.width;
      const uvY = 1.0 - y / rect.height;

      if (isClick) {
        ripplesRef.current.push({ x: uvX, y: uvY, time: 0, intensity: 3.0 });
        if (ripplesRef.current.length > 20) ripplesRef.current.shift();
        startLoop();
      } else {
        const dx = uvX - lastMouseRef.current.x;
        const dy = uvY - lastMouseRef.current.y;
        const velocity = Math.sqrt(dx * dx + dy * dy);

        if (velocity > 0.02) {
          const intensity = Math.min(1.0, velocity * 15);
          ripplesRef.current.push({ x: uvX, y: uvY, time: 0, intensity });
          if (ripplesRef.current.length > 20) ripplesRef.current.shift();
          lastMouseRef.current = { x: uvX, y: uvY };
          startLoop();
        }
      }
    };

    return () => {
      cancelAnimationFrame(animationFrameId);
      if (glRef.current) {
        glRef.current.deleteProgram(program);
        const ext = glRef.current.getExtension("WEBGL_lose_context");
        if (ext) ext.loseContext();
      }
    };
  }, [src, onRippleStateChange]);

  const handleMouseMove = (e) => {
    if (!canvasRef.current || !interactionRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    interactionRef.current(e.clientX - rect.left, e.clientY - rect.top, false);
  };

  const handleTouchMove = (e) => {
    if (!canvasRef.current || !interactionRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    interactionRef.current(
      e.touches[0].clientX - rect.left,
      e.touches[0].clientY - rect.top,
      false
    );
  };

  const handleClick = (e) => {
    if (onClick) onClick(e);
    if (!canvasRef.current || !interactionRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    interactionRef.current(e.clientX - rect.left, e.clientY - rect.top, true);
  };

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full block cursor-pointer z-10"
      onMouseMove={handleMouseMove}
      onTouchMove={handleTouchMove}
      onClick={handleClick}
      style={{ touchAction: "none" }}
    />
  );
};

// --- SMART WRAPPER COMPONENT ---
const WebGLRippleImage = ({ src, alt, onClick, isHovered, isClicked }) => {
  const [isAwake, setIsAwake] = useState(false);
  const [isRippling, setIsRippling] = useState(false);

  useEffect(() => {
    if (isHovered || isClicked) {
      setIsAwake(true);
    } else if (!isRippling) {
      setIsAwake(false);
    }
  }, [isHovered, isClicked, isRippling]);

  return (
    <div className="relative w-full h-full">
      <img
        src={src}
        alt={alt}
        className="absolute inset-0 w-full h-full object-cover"
        onClick={onClick}
      />
      {isAwake && (
        <WebGLCanvasEngine
          src={src}
          onClick={onClick}
          onRippleStateChange={setIsRippling}
        />
      )}
    </div>
  );
};

// --- 新增: CONTACT PAGE DEDICATED WEBGL BACKGROUND ---
// 专门为联系页面渲染巨大的文字视差并产生极具毁灭性的水波扭曲效果
const ContactWebGLBackground = ({ mousePos, clickTrigger }) => {
  const canvasRef = useRef(null);
  const mouseRef = useRef(mousePos);
  const ripplesRef = useRef([]);
  const currentParallax = useRef({ x: 0, y: 0 });

  useEffect(() => {
    mouseRef.current = mousePos;
  }, [mousePos]);

  useEffect(() => {
    if (clickTrigger) {
      ripplesRef.current.push({
        x: clickTrigger.x / window.innerWidth,
        y: 1.0 - clickTrigger.y / window.innerHeight,
        time: 0,
        intensity: 6.0, // 极大的爆破强度
      });
    }
  }, [clickTrigger]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;

    const gl = canvas.getContext("webgl", { alpha: false });
    if (!gl) return;
    gl.viewport(0, 0, canvas.width, canvas.height);

    const vsSource = `
      attribute vec2 a_position;
      attribute vec2 a_texCoord;
      varying vec2 v_texCoord;
      void main() {
        gl_Position = vec4(a_position, 0.0, 1.0);
        v_texCoord = a_texCoord;
      }
    `;

    const fsSource = `
      precision mediump float;
      uniform sampler2D u_image;
      uniform vec4 u_ripples[5];
      uniform int u_rippleCount;
      uniform float u_aspect;
      uniform vec2 u_parallax;
      varying vec2 v_texCoord;

      void main() {
        // 利用视差偏移来裁剪并平移纹理坐标，缩放0.9以隐藏边缘
        vec2 mappedUV = v_texCoord * 0.9 + 0.05;
        vec2 baseUV = mappedUV + u_parallax;

        vec2 offset = vec2(0.0);
        float brightness = 0.0;

        for(int i = 0; i < 5; i++) {
          if (i >= u_rippleCount) break;

          vec2 center = u_ripples[i].xy;
          float time = u_ripples[i].z;
          float intensity = u_ripples[i].w;

          vec2 p = v_texCoord - center; 
          p.x *= u_aspect;

          float dist = length(p);
          
          // 极慢而深沉的巨大水波传播
          float speed = 0.6;
          float radius = time * speed;
          float width = 0.3 + time * 0.2;
          float waveFreq = 12.0;

          float mask = smoothstep(width, 0.0, abs(dist - radius));
          float wave = sin((dist - radius) * waveFreq);
          float decay = max(0.0, 1.0 - time / 2.5); // 持续 2.5 秒

          if (dist > 0.0) {
             offset += normalize(p) * wave * mask * decay * intensity * 0.08;
             // 高光反射
             brightness += mask * max(0.0, wave) * decay * 0.5;
          }
        }

        vec4 color = texture2D(u_image, clamp(baseUV + offset, 0.0, 1.0));
        // 水的折射反光带着微微的冷色调
        color.rgb += brightness * vec3(0.9, 0.95, 1.0);
        gl_FragColor = color;
      }
    `;

    const createShader = (gl, type, source) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      return shader;
    };

    const vertexShader = createShader(gl, gl.VERTEX_SHADER, vsSource);
    const fragmentShader = createShader(gl, gl.FRAGMENT_SHADER, fsSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.useProgram(program);

    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    const posLoc = gl.getAttribLocation(program, "a_position");
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    const texCoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]),
      gl.STATIC_DRAW
    );
    const texLoc = gl.getAttribLocation(program, "a_texCoord");
    gl.enableVertexAttribArray(texLoc);
    gl.vertexAttribPointer(texLoc, 2, gl.FLOAT, false, 0, 0);

    // 在离线 Canvas 中绘制巨大的背景文字并转化为 WebGL 纹理
    const texCanvas = document.createElement("canvas");
    texCanvas.width = canvas.width;
    texCanvas.height = canvas.height;
    const ctx = texCanvas.getContext("2d");
    ctx.fillStyle = "#050505";
    ctx.fillRect(0, 0, texCanvas.width, texCanvas.height);

    ctx.fillStyle = "#1a1a1a";

    // --- 粗野主义排版：极端纵向与横向拉伸文字 ---
    const text = "CONTACT.";
    const baseFontSize = 100; // 使用一个基准字号进行测量
    ctx.font = `bold ${baseFontSize}px system-ui, -apple-system, sans-serif`;

    // 测量文字真实的物理宽度和高度
    const metrics = ctx.measureText(text);
    const textWidth = metrics.width;
    // 近似获取字体的高度 (Ascent + Descent)
    const textHeight =
      (metrics.actualBoundingBoxAscent || baseFontSize * 0.75) +
      (metrics.actualBoundingBoxDescent || baseFontSize * 0.25);

    // 计算 X 轴和 Y 轴的独立拉伸比例
    const scaleX = (texCanvas.width * 0.9) / textWidth; // 横向占满屏幕 90%
    const scaleY = (texCanvas.height * 0.9) / textHeight; // 将纵向拉伸从 95% 降至 90%，增加上下呼吸感

    // 开启独立拉伸绘制
    ctx.save();
    ctx.translate(texCanvas.width / 2, texCanvas.height / 2); // 移动到中心
    ctx.scale(scaleX, scaleY); // 施加变形拉伸
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 0, 0); // 在中心点绘制
    ctx.restore();

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);

    // 告诉 WebGL 翻转 Y 轴，纠正 Canvas 坐标系差异
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);

    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      texCanvas
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    const uRipplesLoc = gl.getUniformLocation(program, "u_ripples");
    const uCountLoc = gl.getUniformLocation(program, "u_rippleCount");
    const uAspectLoc = gl.getUniformLocation(program, "u_aspect");
    const uParallaxLoc = gl.getUniformLocation(program, "u_parallax");

    gl.uniform1f(uAspectLoc, canvas.width / canvas.height);

    let rafId;
    let lastTime = performance.now();

    const render = () => {
      const currentTime = performance.now();
      const dt = (currentTime - lastTime) / 1000;
      lastTime = currentTime;

      const activeRipples = [];
      for (let r of ripplesRef.current) {
        r.time += dt;
        if (r.time < 2.5) activeRipples.push(r);
      }
      ripplesRef.current = activeRipples;

      const ripplesData = new Float32Array(20);
      activeRipples.forEach((r, i) => {
        if (i >= 5) return;
        ripplesData[i * 4 + 0] = r.x;
        ripplesData[i * 4 + 1] = r.y;
        ripplesData[i * 4 + 2] = r.time;
        ripplesData[i * 4 + 3] = r.intensity;
      });

      gl.uniform4fv(uRipplesLoc, ripplesData);
      gl.uniform1i(uCountLoc, Math.min(activeRipples.length, 5));

      // 物理视差缓动计算
      const centerX = window.innerWidth / 2;
      const centerY = window.innerHeight / 2;
      const targetX =
        ((mouseRef.current.x - centerX) / window.innerWidth) * -0.05;
      const targetY =
        ((mouseRef.current.y - centerY) / window.innerHeight) * 0.05; // WebGL Y倒置

      currentParallax.current.x += (targetX - currentParallax.current.x) * 0.05;
      currentParallax.current.y += (targetY - currentParallax.current.y) * 0.05;

      gl.uniform2f(
        uParallaxLoc,
        currentParallax.current.x,
        currentParallax.current.y
      );

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      gl.deleteProgram(program);
      gl.deleteTexture(texture);
      const ext = gl.getExtension("WEBGL_lose_context");
      if (ext) ext.loseContext();
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 w-full h-full z-0 pointer-events-none"
    />
  );
};

// --- MOCK DATA ---
const PROJECTS = [
  {
    id: 1,
    title: "LINDA DOUNIA",
    subtitle: "EDITORIAL / AW25",
    cover: "https://picsum.photos/seed/jv1c/800/1200",
    description:
      "With AW25, Jvision introduces a new paradigm. The shared physical nature of the shifting boxes that emerge when our eyes are shut.",
    images: [
      "https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
      "https://picsum.photos/seed/jv1_1/1200/800",
      "https://picsum.photos/seed/jv1_2/1200/800",
    ],
  },
  {
    id: 2,
    title: "AXIS MUNDI",
    subtitle: "ART DIRECTION",
    cover: "https://picsum.photos/seed/jv2c/800/1200",
    description:
      "Exploring the central pillar of abstract expression through spatial design.",
    images: [
      "https://storage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4",
      "https://picsum.photos/seed/jv2_1/1200/800",
      "https://picsum.photos/seed/jv2_2/1200/800",
    ],
  },
  {
    id: 3,
    title: "DRIES VAN NOTEN",
    subtitle: "BEAUTY CAMPAIGN",
    cover: "https://picsum.photos/seed/jv3c/800/1200",
    description:
      "Bespoke advertising for Dries Van Noten Beauty. A study in texture and scent visualization.",
    images: [
      "https://picsum.photos/seed/jv3_1/1200/800",
      "https://picsum.photos/seed/jv3_2/1200/800",
    ],
  },
  {
    id: 4,
    title: "FULL SPECTRUM",
    subtitle: "EXHIBITION",
    cover: "https://picsum.photos/seed/jv4c/800/1200",
    description:
      "A deep dive into color theory and human perception in modern spaces.",
    images: [
      "https://picsum.photos/seed/jv4_1/1200/800",
      "https://picsum.photos/seed/jv4_2/1200/800",
    ],
  },
  {
    id: 5,
    title: "MINIMAXX",
    subtitle: "PRODUCT DESIGN",
    cover: "https://picsum.photos/seed/jv5c/800/1200",
    description: "Redefining utility through minimal intervention.",
    images: [
      "https://picsum.photos/seed/jv5_1/1200/800",
      "https://picsum.photos/seed/jv5_2/1200/800",
    ],
  },
  {
    id: 6,
    title: "URBAN DRIFT",
    subtitle: "PHOTOGRAPHY",
    cover: "https://picsum.photos/seed/jv6c/800/1200",
    description:
      "POV: Exploring New York's strangest tower. 29 floors and no windows.",
    images: [
      "https://picsum.photos/seed/jv6_1/1200/800",
      "https://picsum.photos/seed/jv6_2/1200/800",
    ],
  },
  {
    id: 7,
    title: "NO EXIT",
    subtitle: "FILM CAMPAIGN",
    cover: "https://picsum.photos/seed/jv7c/800/1200",
    description: "Cinematic stills from the unreleased short film.",
    images: [
      "https://picsum.photos/seed/jv7_1/1200/800",
      "https://picsum.photos/seed/jv7_2/1200/800",
    ],
  },
  {
    id: 8,
    title: "VOID SPACE",
    subtitle: "ARCHITECTURAL STUDY",
    cover: "https://picsum.photos/seed/jv8c/800/1200",
    description:
      "An architectural exploration of negative space and brutalist forms.",
    images: [
      "https://picsum.photos/seed/jv8_1/1200/800",
      "https://picsum.photos/seed/jv8_2/1200/800",
    ],
  },
  {
    id: 9,
    title: "CHROMA",
    subtitle: "DIGITAL ART",
    cover: "https://picsum.photos/seed/jv9c/800/1200",
    description: "Vibrant explorations of digital color spaces and gradients.",
    images: [
      "https://picsum.photos/seed/jv9_1/1200/800",
      "https://picsum.photos/seed/jv9_2/1200/800",
    ],
  },
  {
    id: 10,
    title: "SILHOUETTE",
    subtitle: "FASHION EDITORIAL",
    cover: "https://picsum.photos/seed/jv10c/800/1200",
    description:
      "High contrast silhouettes focusing on structural garment design.",
    images: [
      "https://picsum.photos/seed/jv10_1/1200/800",
      "https://picsum.photos/seed/jv10_2/1200/800",
    ],
  },
  {
    id: 11,
    title: "LUMINA",
    subtitle: "LIGHTING DESIGN",
    cover: "https://picsum.photos/seed/jv11c/800/1200",
    description:
      "Contemporary lighting fixtures blending form and ambient function.",
    images: [
      "https://picsum.photos/seed/jv11_1/1200/800",
      "https://picsum.photos/seed/jv11_2/1200/800",
    ],
  },
  {
    id: 12,
    title: "ECHOES",
    subtitle: "SOUND INSTALLATION",
    cover: "https://picsum.photos/seed/jv12c/800/1200",
    description: "Visualizing soundwaves through physical materials and light.",
    images: [
      "https://picsum.photos/seed/jv12_1/1200/800",
      "https://picsum.photos/seed/jv12_2/1200/800",
    ],
  },
  {
    id: 13,
    title: "MONOLITH",
    subtitle: "SCULPTURE",
    cover: "https://picsum.photos/seed/jv13c/800/1200",
    description:
      "Imposing structural monuments designed for desolate landscapes.",
    images: [
      "https://picsum.photos/seed/jv13_1/1200/800",
      "https://picsum.photos/seed/jv13_2/1200/800",
    ],
  },
  {
    id: 14,
    title: "AURA",
    subtitle: "PERFUME PACKAGING",
    cover: "https://picsum.photos/seed/jv14c/800/1200",
    description: "Bottle concepts inspired by atmospheric optical phenomena.",
    images: [
      "https://picsum.photos/seed/jv14_1/1200/800",
      "https://picsum.photos/seed/jv14_2/1200/800",
    ],
  },
  {
    id: 15,
    title: "NEO TOKYO",
    subtitle: "STREET PHOTOGRAPHY",
    cover: "https://picsum.photos/seed/jv15c/800/1200",
    description: "Urban density and neon bleeding through the rain.",
    images: [
      "https://picsum.photos/seed/jv15_1/1200/800",
      "https://picsum.photos/seed/jv15_2/1200/800",
    ],
  },
  {
    id: 16,
    title: "PRISM",
    subtitle: "GLASSWORK",
    cover: "https://picsum.photos/seed/jv16c/800/1200",
    description: "Refractive experiments in hand-blown glass.",
    images: [
      "https://picsum.photos/seed/jv16_1/1200/800",
      "https://picsum.photos/seed/jv16_2/1200/800",
    ],
  },
  {
    id: 17,
    title: "OASIS",
    subtitle: "INTERIOR ARCHITECTURE",
    cover: "https://picsum.photos/seed/jv17c/800/1200",
    description:
      "Integrating organic life into sterile corporate environments.",
    images: [
      "https://picsum.photos/seed/jv17_1/1200/800",
      "https://picsum.photos/seed/jv17_2/1200/800",
    ],
  },
];

// --- COMPONENTS ---

const Navigation = ({ onLogoClick, onAboutClick, onContactClick }) => (
  <nav className="fixed top-0 left-0 w-full p-6 md:p-8 flex items-center justify-between z-50 mix-blend-difference text-white pointer-events-none">
    <div className="flex items-center justify-between w-full md:w-auto md:justify-start gap-4 md:gap-12 pointer-events-auto">
      <button
        onClick={onLogoClick}
        className="text-lg md:text-xl font-bold tracking-[0.2em] uppercase hover:opacity-70 transition-opacity"
      >
        JCvision
      </button>
      <div className="flex gap-4 md:gap-8 text-[9px] md:text-[11px] tracking-[0.15em] font-medium">
        <button
          onClick={onAboutClick}
          className="hover:opacity-60 transition-opacity whitespace-nowrap"
        >
          ABOUT ME
        </button>
        <button
          onClick={onContactClick}
          className="hover:opacity-60 transition-opacity"
        >
          CONTACT
        </button>
      </div>
    </div>
  </nav>
);

const AboutView = ({ onClose }) => {
  const [isVisible, setIsVisible] = useState(false);
  const [isPressed, setIsPressed] = useState(false);
  const maskRef = useRef(null);

  const targetMouse = useRef({
    x: typeof window !== "undefined" ? window.innerWidth / 2 : 0,
    y: typeof window !== "undefined" ? window.innerHeight / 2 : 0,
  });
  const currentMouse = useRef({ ...targetMouse.current });

  const targetSize = useRef(25);
  const currentSize = useRef(25);

  useEffect(() => {
    const timer = setTimeout(() => setIsVisible(true), 50);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    targetSize.current = isPressed ? 150 : 25;
  }, [isPressed]);

  useEffect(() => {
    let rafId;
    const updateFrame = () => {
      currentMouse.current.x +=
        (targetMouse.current.x - currentMouse.current.x) * 0.1;
      currentMouse.current.y +=
        (targetMouse.current.y - currentMouse.current.y) * 0.1;
      currentSize.current += (targetSize.current - currentSize.current) * 0.08;

      if (maskRef.current) {
        maskRef.current.style.setProperty(
          "--mouse-x",
          `${currentMouse.current.x}px`
        );
        maskRef.current.style.setProperty(
          "--mouse-y",
          `${currentMouse.current.y}px`
        );
        maskRef.current.style.setProperty(
          "--spotlight-size",
          `${currentSize.current}vw`
        );
      }
      rafId = requestAnimationFrame(updateFrame);
    };
    rafId = requestAnimationFrame(updateFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleMouseMove = (e) => {
    targetMouse.current = { x: e.clientX, y: e.clientY };
  };

  const handleTouchMove = (e) => {
    targetMouse.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  return (
    <div
      className={`fixed inset-0 bg-[#050505] z-50 overflow-hidden transition-opacity duration-700 ease-in-out cursor-crosshair ${
        isVisible ? "opacity-100" : "opacity-0"
      }`}
      onMouseMove={handleMouseMove}
      onTouchMove={handleTouchMove}
      onMouseDown={() => setIsPressed(true)}
      onMouseUp={() => setIsPressed(false)}
      onMouseLeave={() => setIsPressed(false)}
      onTouchStart={(e) => {
        handleTouchMove(e);
        setIsPressed(true);
      }}
      onTouchEnd={() => setIsPressed(false)}
    >
      <div
        ref={maskRef}
        className="absolute inset-0 z-0 pointer-events-none"
        style={{
          WebkitMaskImage:
            "radial-gradient(circle var(--spotlight-size, 25vw) at var(--mouse-x, 50vw) var(--mouse-y, 50vh), black 0%, transparent 80%)",
          maskImage:
            "radial-gradient(circle var(--spotlight-size, 25vw) at var(--mouse-x, 50vw) var(--mouse-y, 50vh), black 0%, transparent 80%)",
        }}
      >
        <video
          src="https://storage.googleapis.com/gtv-videos-bucket/sample/TearsOfSteel.mp4"
          autoPlay
          loop
          muted
          playsInline
          className={`w-full h-full object-cover transition-all duration-700 ease-out ${
            isPressed
              ? "opacity-100 grayscale-0 contrast-100"
              : "opacity-60 grayscale contrast-150"
          }`}
        />
      </div>

      <div className="absolute inset-0 z-10 flex flex-col items-center justify-center pointer-events-none mix-blend-difference text-white">
        <h1 className="text-[12vw] md:text-[15vw] font-bold leading-[0.8] tracking-tighter uppercase">
          Jvision
        </h1>
        <p className="text-[2vw] md:text-[1.5vw] tracking-[0.8em] mt-8 md:mt-12 uppercase font-light">
          Defining The Unseen
        </p>

        <div
          className={`mt-16 text-[10px] tracking-[0.3em] transition-opacity duration-500 ${
            isPressed ? "opacity-0" : "opacity-70 animate-pulse"
          }`}
        >
          [ HOLD TO REVEAL ]
        </div>

        <div className="absolute bottom-12 flex justify-between w-full px-8 md:px-16 text-[8px] md:text-[10px] tracking-[0.2em] uppercase opacity-50">
          <span className="w-1/3 text-left">Visual Artist</span>
          <span className="w-1/3 text-center">Est. 2026</span>
          <span className="w-1/3 text-right">Stockholm / Global</span>
        </div>
      </div>

      <button
        onClick={() => {
          setIsVisible(false);
          setTimeout(onClose, 700);
        }}
        className="absolute top-10 right-10 text-[11px] tracking-[0.15em] text-white mix-blend-difference hover:opacity-50 transition-opacity z-20 pointer-events-auto"
      >
        [ CLOSE ]
      </button>
    </div>
  );
};

// --- CONTACT 页面 ---
const ContactView = ({ onClose }) => {
  const [isVisible, setIsVisible] = useState(false);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [magnetPos, setMagnetPos] = useState({ x: 0, y: 0 });
  const [isCopied, setIsCopied] = useState(false);

  // 用于将点击事件参数传递给底层的 WebGL 引擎
  const [clickTrigger, setClickTrigger] = useState(null);

  const emailRef = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => setIsVisible(true), 50);
    return () => clearTimeout(timer);
  }, []);

  const handleMouseMove = (e) => {
    setMousePos({ x: e.clientX, y: e.clientY });

    if (emailRef.current) {
      const rect = emailRef.current.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const distX = e.clientX - centerX;
      const distY = e.clientY - centerY;
      const distance = Math.sqrt(distX * distX + distY * distY);

      if (distance < 200) {
        setMagnetPos({ x: distX * 0.2, y: distY * 0.2 });
      } else {
        setMagnetPos({ x: 0, y: 0 });
      }
    }
  };

  const handleCopy = (e) => {
    if (isCopied) return;

    // 更新为你的真实邮箱
    const textToCopy = "chenjie99991@icloud.com";
    const textArea = document.createElement("textarea");
    textArea.value = textToCopy;
    document.body.appendChild(textArea);
    textArea.select();
    try {
      document.execCommand("copy");
    } catch (err) {
      console.error("Fallback copy method failed", err);
    }
    document.body.removeChild(textArea);

    setIsCopied(true);
    // 触发真实的 WebGL 水滴爆破，带上时间戳确保每次点击都会更新
    setClickTrigger({ x: e.clientX, y: e.clientY, ts: Date.now() });

    setTimeout(() => {
      setIsCopied(false);
    }, 2500);
  };

  return (
    <div
      className={`fixed inset-0 bg-[#050505] z-50 overflow-hidden flex items-center justify-center transition-opacity duration-700 ease-in-out ${
        isVisible ? "opacity-100" : "opacity-0"
      }`}
      onMouseMove={handleMouseMove}
    >
      {/* 接管背景渲染和视差扭曲的 WebGL 引擎 */}
      <ContactWebGLBackground mousePos={mousePos} clickTrigger={clickTrigger} />

      {/* 磁性可交互主体区域 */}
      <div
        ref={emailRef}
        onClick={handleCopy}
        className="relative z-20 text-white font-medium tracking-[0.2em] md:tracking-[0.3em] text-[4vw] md:text-[2.5vw] uppercase cursor-pointer select-none"
        style={{
          transform: `translate(${magnetPos.x}px, ${magnetPos.y}px)`,
          transition:
            magnetPos.x === 0
              ? "transform 0.5s cubic-bezier(0.2, 0.8, 0.2, 1)"
              : "none",
        }}
      >
        <div
          className={`transition-opacity duration-300 ${
            isCopied ? "opacity-0" : "opacity-100"
          }`}
        >
          CHENJIE99991@ICLOUD.COM
        </div>
        <div
          className={`absolute inset-0 flex items-center justify-center whitespace-nowrap text-green-400 transition-opacity duration-300 ${
            isCopied ? "opacity-100 scale-110" : "opacity-0 scale-90"
          }`}
        >
          [ COPIED TO CLIPBOARD ]
        </div>
      </div>

      {/* 极小的角落细节排版 - 极简地点 */}
      <div className="absolute top-10 left-10 text-[9px] tracking-[0.2em] text-white uppercase z-20 pointer-events-none">
        Stockholm, Sweden
      </div>

      {/* 极小的角落细节排版 - 专注 LinkedIn 并增加真实可点击交互 */}
      <div className="absolute bottom-10 left-10 text-[9px] tracking-[0.2em] text-gray-500 uppercase flex flex-col gap-2 z-20 pointer-events-auto">
        <span className="text-white pointer-events-none">Network</span>
        <a
          href="https://www.linkedin.com/in/jie-chen-1768a725/"
          target="_blank"
          rel="noopener noreferrer"
          className="hover:text-white transition-colors cursor-pointer"
        >
          LinkedIn ↗
        </a>
      </div>

      <button
        onClick={() => {
          setIsVisible(false);
          setTimeout(onClose, 700);
        }}
        className="absolute top-10 right-10 text-[11px] tracking-[0.15em] text-white hover:opacity-50 transition-opacity z-20 pointer-events-auto"
      >
        [ CLOSE ]
      </button>
    </div>
  );
};

const DetailView = ({ project, onClose }) => {
  const [isVisible, setIsVisible] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [showInfo, setShowInfo] = useState(false);

  const isScrolling = useRef(false);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);

  const mediaList = project.images.map((url) => ({
    url,
    isVideo: url.endsWith(".mp4") || url.includes(".mp4"),
  }));

  useEffect(() => {
    const timer = setTimeout(() => setIsVisible(true), 50);
    return () => clearTimeout(timer);
  }, []);

  const handleWheel = (e) => {
    if (showInfo || isScrolling.current) return;

    if (Math.abs(e.deltaY) > 25 || Math.abs(e.deltaX) > 25) {
      isScrolling.current = true;
      const direction =
        Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;

      if (direction > 0 && currentIndex < mediaList.length - 1) {
        setCurrentIndex((prev) => prev + 1);
      } else if (direction < 0 && currentIndex > 0) {
        setCurrentIndex((prev) => prev - 1);
      }

      setTimeout(() => {
        isScrolling.current = false;
      }, 1000);
    }
  };

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e) => {
    if (showInfo || isScrolling.current) return;
    const deltaX = touchStartX.current - e.touches[0].clientX;
    const deltaY = touchStartY.current - e.touches[0].clientY;

    if (Math.abs(deltaX) > 40 || Math.abs(deltaY) > 40) {
      isScrolling.current = true;
      const direction = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;

      if (direction > 0 && currentIndex < mediaList.length - 1) {
        setCurrentIndex((prev) => prev + 1);
      } else if (direction < 0 && currentIndex > 0) {
        setCurrentIndex((prev) => prev - 1);
      }
      setTimeout(() => {
        isScrolling.current = false;
      }, 1000);
    }
  };

  if (!project) return null;

  return (
    <div
      className={`fixed inset-0 bg-[#0a0a0a] z-50 overflow-hidden transition-opacity duration-700 ease-in-out ${
        isVisible ? "opacity-100" : "opacity-0"
      }`}
      onWheel={handleWheel}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
    >
      <div
        className="flex w-full h-full transition-transform duration-[1.2s] ease-[cubic-bezier(0.86,0,0.07,1)]"
        style={{ transform: `translateX(-${currentIndex * 100}vw)` }}
      >
        {mediaList.map((media, idx) => (
          <div
            key={idx}
            className="w-[100vw] h-[100vh] flex-shrink-0 relative bg-[#111]"
          >
            {media.isVideo ? (
              <video
                src={media.url}
                autoPlay
                loop
                muted
                playsInline
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={media.url}
                alt={`${project.title} detail ${idx}`}
                className="w-full h-full object-cover"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/60 pointer-events-none" />
          </div>
        ))}
      </div>

      <div className="absolute inset-0 pointer-events-none z-10 p-6 md:p-10 flex flex-col justify-between text-white mix-blend-difference">
        <div className="flex justify-between items-start">
          <span className="text-xl font-bold tracking-[0.2em] uppercase">
            Jvision
          </span>
          <div className="flex flex-col items-end gap-2">
            <button
              onClick={() => {
                setIsVisible(false);
                setTimeout(onClose, 700);
              }}
              className="text-[11px] tracking-[0.15em] font-medium pointer-events-auto hover:opacity-50 transition-opacity"
            >
              [ CLOSE ]
            </button>
            <span className="text-[11px] tracking-[0.2em] font-mono opacity-50">
              {(currentIndex + 1).toString().padStart(2, "0")} /{" "}
              {mediaList.length.toString().padStart(2, "0")}
            </span>
          </div>
        </div>

        <div className="flex justify-between items-end">
          <div className="flex flex-col gap-2">
            <h1 className="text-4xl md:text-7xl font-normal tracking-tighter uppercase leading-none">
              {project.title}
            </h1>
            <p className="text-[10px] md:text-xs tracking-[0.3em] opacity-70 ml-1">
              {project.subtitle}
            </p>
          </div>
          <button
            onClick={() => setShowInfo(true)}
            className="text-[11px] tracking-[0.15em] font-medium pointer-events-auto hover:opacity-50 transition-opacity mb-2"
          >
            [ INFO ]
          </button>
        </div>
      </div>

      <div
        className={`absolute inset-0 bg-black/80 backdrop-blur-xl z-20 flex items-center justify-center p-8 transition-all duration-700 ease-[cubic-bezier(0.86,0,0.07,1)] ${
          showInfo
            ? "opacity-100 pointer-events-auto"
            : "opacity-0 pointer-events-none"
        }`}
      >
        <button
          onClick={() => setShowInfo(false)}
          className="absolute top-10 right-10 text-[11px] tracking-[0.15em] text-white hover:opacity-50 transition-opacity"
        >
          [ CLOSE INFO ]
        </button>

        <div className="max-w-2xl text-white text-center flex flex-col items-center">
          <p className="text-[10px] tracking-[0.3em] opacity-50 mb-6">
            {project.subtitle}
          </p>
          <h2 className="text-4xl font-normal tracking-tight mb-8 uppercase">
            {project.title}
          </h2>
          <p className="text-sm md:text-base leading-relaxed opacity-80 mb-16 max-w-lg font-light">
            {project.description}
          </p>

          <div className="flex justify-center gap-12 text-[10px] tracking-[0.2em] opacity-60">
            <div className="flex flex-col gap-3">
              <span>ROLE</span>
              <span className="text-white font-medium">ART DIRECTION</span>
            </div>
            <div className="flex flex-col gap-3">
              <span>CLIENT</span>
              <span className="text-white font-medium">JVISION STUDIO</span>
            </div>
            <div className="flex flex-col gap-3">
              <span>YEAR</span>
              <span className="text-white font-medium">2026</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default function App() {
  const [activeProject, setActiveProject] = useState(null);
  const [showAbout, setShowAbout] = useState(false);
  const [showContact, setShowContact] = useState(false);
  const [hoveredId, setHoveredId] = useState(null);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const cardsRef = useRef([]);
  const targetScroll = useRef(0);
  const currentScroll = useRef(0);
  const hoveredIdRef = useRef(null);
  const clickedIdRef = useRef(null);

  const cardAnimData = useRef(
    PROJECTS.map(() => ({
      scale: 1,
      hoverOpacity: 1,
      blurOffset: 0,
    }))
  );

  useEffect(() => {
    let isDragging = false;
    let startY = 0;

    const handleWheel = (e) => {
      if (!activeProject && !isTransitioning) {
        targetScroll.current += e.deltaY * 0.003;
      }
    };

    const handleMouseDown = (e) => {
      if (!activeProject && !isTransitioning) {
        isDragging = true;
        startY = e.clientY;
      }
    };

    const handleMouseMove = (e) => {
      if (isDragging && !activeProject && !isTransitioning) {
        const delta = startY - e.clientY;
        targetScroll.current += delta * 0.005;
        startY = e.clientY;
      }
    };

    const handleMouseUp = () => {
      isDragging = false;
    };

    const handleTouchStart = (e) => {
      if (!activeProject && !isTransitioning) startY = e.touches[0].clientY;
    };

    const handleTouchMove = (e) => {
      if (!activeProject && !isTransitioning) {
        const delta = startY - e.touches[0].clientY;
        targetScroll.current += delta * 0.005;
        startY = e.touches[0].clientY;
      }
    };

    window.addEventListener("wheel", handleWheel, { passive: true });
    window.addEventListener("mousedown", handleMouseDown);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: true });

    return () => {
      window.removeEventListener("wheel", handleWheel);
      window.removeEventListener("mousedown", handleMouseDown);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
    };
  }, [activeProject, isTransitioning]);

  useEffect(() => {
    let rafId;
    const total = PROJECTS.length;

    const updateFrame = () => {
      currentScroll.current +=
        (targetScroll.current - currentScroll.current) * 0.08;

      cardsRef.current.forEach((card, i) => {
        if (!card) return;

        const isHovered = hoveredIdRef.current === PROJECTS[i].id;
        const isClicked = clickedIdRef.current === PROJECTS[i].id;
        const isTransitioningCurrent = clickedIdRef.current !== null;
        const isAnyHovered = hoveredIdRef.current !== null;

        const anim = cardAnimData.current[i];

        let rawP = (i - currentScroll.current) % total;
        let p = rawP < 0 ? rawP + total : rawP;
        let centeredP = p - total / 2;

        const isMobile = window.innerWidth < 768;
        const spreadX = isMobile ? 70 : 120;
        const spreadY = isMobile ? -60 : -90;
        const spreadZ = isMobile ? -140 : -180;

        const tx = centeredP * spreadX;
        const ty = centeredP * spreadY;
        const tz = centeredP * spreadZ;

        const edgeDist = Math.min(p, total - p);
        const baseOpacity = Math.min(1, edgeDist * 1.5);

        const distFromCenter = Math.abs(centeredP);
        const defaultBlur = Math.max(0, distFromCenter * 1.5 - 1);

        const targetScale = isClicked ? 1.15 : isHovered ? 1.05 : 1;

        const targetHoverOpacity = isClicked
          ? 1
          : isTransitioningCurrent
          ? 0.0
          : isHovered
          ? 1
          : isAnyHovered
          ? 0.2
          : 1;
        const targetBlurOffset = isClicked
          ? 0
          : isTransitioningCurrent
          ? 20
          : isHovered
          ? -20
          : isAnyHovered
          ? 8
          : 0;

        anim.scale += (targetScale - anim.scale) * 0.1;

        const opacitySpeed = isTransitioningCurrent && !isClicked ? 0.15 : 0.1;
        anim.hoverOpacity +=
          (targetHoverOpacity - anim.hoverOpacity) * opacitySpeed;
        anim.blurOffset += (targetBlurOffset - anim.blurOffset) * 0.1;

        const finalOpacity = baseOpacity * anim.hoverOpacity;
        const finalBlur = Math.max(0, defaultBlur + anim.blurOffset);

        const zIndex = isClicked ? 999 : Math.round(100 - p * 10);

        card.style.transform = `
          translate3d(calc(-50% + ${tx}px), calc(-50% + ${ty}px), ${tz}px) 
          scale(${anim.scale})
        `;
        card.style.opacity = finalOpacity;
        card.style.filter = `blur(${finalBlur}px)`;
        card.style.zIndex = zIndex;

        const isGlobalTransitioning = clickedIdRef.current !== null;
        const isClickable =
          finalOpacity > 0.05 && (!isGlobalTransitioning || isClicked);
        card.style.pointerEvents = isClickable ? "auto" : "none";
      });

      rafId = requestAnimationFrame(updateFrame);
    };

    rafId = requestAnimationFrame(updateFrame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleMouseEnter = (id) => {
    if (isTransitioning) return;
    setHoveredId(id);
    hoveredIdRef.current = id;
  };

  const handleMouseLeave = () => {
    if (isTransitioning) return;
    setHoveredId(null);
    hoveredIdRef.current = null;
  };

  const handleProjectSelect = (e, project) => {
    if (isTransitioning || activeProject) return;

    setIsTransitioning(true);
    clickedIdRef.current = project.id;

    setTimeout(() => {
      setActiveProject(project);
      window.scrollTo(0, 0);
      setIsTransitioning(false);
      clickedIdRef.current = null;
    }, 1000);
  };

  return (
    <div className="font-sans text-gray-900 bg-[#fafafa] min-h-screen overflow-hidden selection:bg-black selection:text-white">
      <Navigation
        onLogoClick={() => {
          setActiveProject(null);
          setShowAbout(false);
          setShowContact(false);
        }}
        onAboutClick={() => {
          setShowAbout(true);
          setShowContact(false);
        }}
        onContactClick={() => {
          setShowContact(true);
          setShowAbout(false);
        }}
      />

      <main
        className="relative w-full h-screen flex items-center justify-center"
        style={{
          perspective: "2000px",
          transformStyle: "preserve-3d",
        }}
      >
        <div
          className="relative w-full h-full flex items-center justify-center"
          style={{ transformStyle: "preserve-3d" }}
        >
          {PROJECTS.map((project, index) => (
            <div
              key={project.id}
              ref={(el) => (cardsRef.current[index] = el)}
              onMouseEnter={() => handleMouseEnter(project.id)}
              onMouseLeave={handleMouseLeave}
              className="absolute top-1/2 left-1/2 group w-[180px] h-[250px] sm:w-[220px] sm:h-[300px] md:w-[32vh] md:h-[45vh] will-change-transform"
              style={{ transformStyle: "preserve-3d" }}
            >
              <div className="relative w-full h-full overflow-hidden bg-[#e0e0e0] shadow-[0_15px_50px_rgba(0,0,0,0.1)] group-hover:shadow-[0_30px_60px_rgba(0,0,0,0.2)] transition-shadow duration-500 rounded-[2px]">
                <div className="w-full h-full transition-transform duration-700 ease-out group-hover:scale-105">
                  <WebGLRippleImage
                    src={project.cover}
                    alt={project.title}
                    isHovered={hoveredId === project.id}
                    isClicked={clickedIdRef.current === project.id}
                    onClick={(e) => handleProjectSelect(e, project)}
                  />
                </div>
              </div>

              <div
                className={`absolute top-1/2 -right-12 translate-x-full -translate-y-1/2 bg-white px-4 py-2 border border-gray-100 transition-all duration-500 ease-out whitespace-nowrap pointer-events-none shadow-sm ${
                  hoveredId === project.id && !isTransitioning
                    ? "opacity-100 translate-x-4"
                    : "opacity-0"
                }`}
              >
                <p className="text-[10px] tracking-[0.2em] font-medium text-black">
                  {project.title}
                </p>
              </div>
            </div>
          ))}
        </div>
      </main>

      {activeProject && (
        <DetailView
          project={activeProject}
          onClose={() => setActiveProject(null)}
        />
      )}

      {showAbout && <AboutView onClose={() => setShowAbout(false)} />}

      {/* 挂载 Contact 页面 */}
      {showContact && <ContactView onClose={() => setShowContact(false)} />}
    </div>
  );
}
