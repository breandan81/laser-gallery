// three.js for the classic (non-module) game scripts: Check Six (six.js) reads window.THREE.
// Module scripts run after the page has parsed, long before anyone can pick the game from the menu.
import * as THREE from './vendor/three/three.module.js';
window.THREE = THREE;
