import * as THREE from 'three';

/**
 * Procedural CanvasTexture generators for the F-35B cockpit simulation.
 * Zero external image/texture dependencies.
 */
export function createCarrierDeckTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const width = 1024;
  const height = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  // Base non-skid dark slate asphalt deck
  ctx.fillStyle = '#2d333b';
  ctx.fillRect(0, 0, width, height);

  // Fine non-skid grit noise & subtle tire skid variation
  for (let i = 0; i < 42000; i++) {
    const x = Math.random() * width;
    const y = Math.random() * height;
    const v = 36 + Math.floor(Math.random() * 24);
    ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Slight weathered panel seams
  ctx.strokeStyle = 'rgba(18, 22, 28, 0.35)';
  ctx.lineWidth = 2;
  for (let y = 0; y < height; y += 96) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Outer deck edge safety stripe (white + amber)
  ctx.fillStyle = '#d1d5db';
  ctx.fillRect(28, 28, 12, height - 56);
  ctx.fillRect(width - 40, 28, 12, height - 56);
  ctx.fillRect(28, 28, width - 56, 14);
  ctx.fillRect(28, height - 42, width - 56, 14);

  // Centerline launch/STO tramline (port side of island)
  const laneX = Math.round(width * 0.44);
  ctx.fillStyle = '#eab308';
  ctx.fillRect(laneX - 9, 80, 18, height - 160);

  // Dashed foul line
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 10;
  ctx.setLineDash([40, 28]);
  ctx.beginPath();
  ctx.moveTo(laneX + 195, 160);
  ctx.lineTo(laneX + 195, height - 140);
  ctx.stroke();
  ctx.setLineDash([]);

  // Secondary parallel white guideline
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.85)';
  ctx.lineWidth = 7;
  ctx.setLineDash([64, 48]);
  ctx.beginPath();
  ctx.moveTo(laneX - 180, 120);
  ctx.lineTo(laneX - 180, height - 120);
  ctx.stroke();
  ctx.setLineDash([]);

  // Tire wear tracks down STO lane
  const gradLeft = ctx.createLinearGradient(laneX - 130, 0, laneX - 60, 0);
  gradLeft.addColorStop(0, 'rgba(12,14,18,0)');
  gradLeft.addColorStop(0.5, 'rgba(12,14,18,0.42)');
  gradLeft.addColorStop(1, 'rgba(12,14,18,0)');
  ctx.fillStyle = gradLeft;
  ctx.fillRect(laneX - 130, 100, 70, height - 200);

  const gradRight = ctx.createLinearGradient(laneX + 60, 0, laneX + 130, 0);
  gradRight.addColorStop(0, 'rgba(12,14,18,0)');
  gradRight.addColorStop(0.5, 'rgba(12,14,18,0.42)');
  gradRight.addColorStop(1, 'rgba(12,14,18,0)');
  ctx.fillStyle = gradRight;
  ctx.fillRect(laneX + 60, 100, 70, height - 200);

  // Landing spots circles & numbers (STOVL Spots 1, 2, 3, 4)
  const spots = [
    { y: 1620, label: '6' },
    { y: 1320, label: '5' },
    { y: 980, label: '1' },
    { y: 640, label: '2' },
    { y: 340, label: '3' },
  ];

  for (const spot of spots) {
    // Circle
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(laneX, spot.y, 76, 0, Math.PI * 2);
    ctx.stroke();

    // Inner cross/align mark
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(laneX - 96, spot.y);
    ctx.lineTo(laneX - 42, spot.y);
    ctx.moveTo(laneX + 42, spot.y);
    ctx.lineTo(laneX + 96, spot.y);
    ctx.stroke();

    // Big bold spot number
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 74px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spot.label, laneX, spot.y + 4);
  }

  // Bow hull number "6" near top (bow is -Z)
  ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
  ctx.font = 'bold 150px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('6', laneX + 120, 190);

  // Stern chevrons near bottom (aft approach)
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 16;
  ctx.beginPath();
  ctx.moveTo(laneX - 110, height - 120);
  ctx.lineTo(laneX, height - 190);
  ctx.lineTo(laneX + 110, height - 120);
  ctx.stroke();

  // Horizontal distance markers along launch lane
  ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
  ctx.font = 'bold 34px monospace';
  ctx.textAlign = 'right';
  const markers = [
    { y: 1500, txt: '750' },
    { y: 1180, txt: '550' },
    { y: 840, txt: '350' },
    { y: 490, txt: '150' },
  ];
  for (const m of markers) {
    ctx.fillText(m.txt, laneX - 205, m.y);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

export function createStealthSkinTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Have Glass V dark tactical gray base
  ctx.fillStyle = '#4e5864';
  ctx.fillRect(0, 0, size, size);

  // Subtle metallic micro-grain
  for (let i = 0; i < 6500; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const shade = 70 + Math.floor(Math.random() * 20);
    ctx.fillStyle = `rgba(${shade}, ${shade + 8}, ${shade + 16}, 0.2)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Iconic F-35 sawtooth RAM tape panel seams (lighter gray)
  ctx.strokeStyle = '#6c7785';
  ctx.lineWidth = 7;
  ctx.beginPath();
  for (let y = 0; y <= size; y += 128) {
    ctx.moveTo(0, y);
    for (let x = 0; x <= size; x += 64) {
      ctx.lineTo(x + 32, y + 14);
      ctx.lineTo(x + 64, y);
    }
  }
  ctx.stroke();

  ctx.strokeStyle = '#38404a';
  ctx.lineWidth = 2;
  for (let x = 0; x <= size; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

export function createOceanBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const w =
        Math.sin(u * 3 + v * 2) * 0.35 +
        Math.cos(u * 5 - v * 4) * 0.25 +
        Math.sin(u * 9 + v * 7) * 0.18 +
        Math.cos(u * 13 - v * 11) * 0.1;
      const val = Math.floor(128 + w * 95);
      const idx = (y * size + x) * 4;
      img.data[idx] = val;
      img.data[idx + 1] = val;
      img.data[idx + 2] = val;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(42, 42);
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.62)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRadialGlowTexture(innerHex: string, outerHex: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, innerHex);
  grad.addColorStop(0.45, outerHex);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
