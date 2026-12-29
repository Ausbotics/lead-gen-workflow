// The lights in the room, set from the time of day and the weather.
import * as THREE from 'three';
import { RoomEnvironment } from '/static/vendor/three/RoomEnvironment.js';

const mix = THREE.MathUtils.lerp, OVERCAST = new THREE.Color('#C9D6EA');

export class Lighting {
  constructor(scene, renderer) {
    this.scene = scene;
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    const sun = this.sun = new THREE.DirectionalLight('#FFFFFF');
    sun.position.set(-8, 10, 8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 9, bottom: -8, near: 1, far: 34 });
    sun.shadow.radius = 5;
    sun.shadow.normalBias = 0.03;
    this.rim = new THREE.DirectionalLight('#FFFFFF'); // from the window, so the robots stand out
    this.rim.position.set(-2, 6, -8);
    // the string of bulbs: only three real lights, the rest is glow
    this.bulbs = [-6, 0.2, 6.6].map((x) => {
      const light = new THREE.PointLight('#FFB65E', 0, 9, 1.5);
      light.position.set(x, 5.0, -2.7);
      return light;
    });
    scene.add(sun, this.rim, ...this.bulbs);
  }

  apply(air, flash) {
    const dull = 1 - air.gray * 0.6;
    this.scene.environmentIntensity = air.fill * (1 - air.gray * 0.12) + flash * 0.25;
    this.sun.color.copy(air.sun).lerp(OVERCAST, air.gray * 0.6);
    this.sun.intensity = air.sunlight * dull;
    this.rim.color.copy(air.rim);
    this.rim.intensity = air.rimlight * dull + flash * 5;
    for (const light of this.bulbs) light.intensity = mix(2, 15, lamps(air));
  }
}

// Lamps come on in the dark, and partly in dull weather.
export const lamps = (air) => Math.min(1, air.lamps + air.gray * 0.35);
