// Shared materials and small building helpers.
import * as THREE from 'three';
import { RoundedBoxGeometry } from '/static/vendor/three/RoundedBoxGeometry.js';

export const matte = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...extra });
export const gloss = (color, extra = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.25, ...extra });
export const metal = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.85 });
export const glow = (color, strength = 1) => new THREE.MeshStandardMaterial({ color: '#0A0A0A', emissive: color, emissiveIntensity: strength });

export function add(parent, geometry, material, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

export const box = (w, h, d, r = 0.04) => new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.05, h / 2.05, d / 2.05));
export const rod = (r, h, r2 = r, sides = 24) => new THREE.CylinderGeometry(r, r2, h, sides);
export const ball = (r) => new THREE.SphereGeometry(r, 28, 20);
export const pill = (r, h) => new THREE.CapsuleGeometry(r, h, 8, 20);

export function picture(width, height, paint) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const redraw = (...values) => { pen.clearRect(0, 0, width, height); paint(pen, width, height, ...values); texture.needsUpdate = true; };
  return { texture, redraw };
}

let blot = null;
// A soft dark patch where a thing meets the floor.
export function shade(parent, x, z, w, d, dark = 0.42) {
  if (!blot) {
    blot = picture(128, 128, (pen) => {
      const soft = pen.createRadialGradient(64, 64, 14, 64, 64, 64);
      soft.addColorStop(0, 'rgba(52,28,12,1)');
      soft.addColorStop(1, 'rgba(52,28,12,0)');
      pen.fillStyle = soft;
      pen.fillRect(0, 0, 128, 128);
    });
    blot.redraw();
  }
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map: blot.texture, transparent: true, opacity: dark, depthWrite: false }));
  patch.rotation.x = -Math.PI / 2;
  patch.position.set(x, 0.02, z);
  parent.add(patch);
}
