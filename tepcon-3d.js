/* Tepcon: soft, expressive 3D rabbit with smooth, personality-rich motion. */
(function (global) {
  'use strict';

  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
  let threePromise = null;

  function loadThree() {
    if (!threePromise) threePromise = import(THREE_URL);
    return threePromise;
  }

  function makeMaterial(THREE, color, roughness, extra) {
    return new THREE.MeshPhysicalMaterial(Object.assign({
      color: color,
      roughness: roughness == null ? 0.42 : roughness,
      metalness: 0.005
    }, extra || {}));
  }

  function addSphere(THREE, parent, material, position, scale, segments) {
    const detail = Math.max(48, segments || 48);
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, detail, Math.max(24, detail >> 1)),
      material
    );
    mesh.position.set(position[0], position[1], position[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function addFurLayer(THREE, parent, center, radii, count, seed) {
    const geometry = new THREE.ConeGeometry(0.0038, 0.032, 3, 1);
    geometry.translate(0, 0.016, 0);
    const material = makeMaterial(THREE, 0xfffefa, 0.86);
    const hairs = new THREE.InstancedMesh(geometry, material, count);
    const dummy = new THREE.Object3D();
    const up = new THREE.Vector3(0, 1, 0);
    let state = seed >>> 0;
    function random() { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; }
    for (let i = 0; i < count; i++) {
      const z = random() * 2 - 1, angle = random() * Math.PI * 2;
      const ring = Math.sqrt(1 - z * z);
      const nx = ring * Math.cos(angle), ny = z, nz = ring * Math.sin(angle);
      const normal = new THREE.Vector3(nx / radii[0], ny / radii[1], nz / radii[2]).normalize();
      dummy.position.set(center[0] + nx * radii[0], center[1] + ny * radii[1], center[2] + nz * radii[2]);
      dummy.quaternion.setFromUnitVectors(up, normal);
      dummy.rotateY(random() * Math.PI * 2);
      dummy.scale.set(0.75 + random() * 0.5, 0.6 + random() * 0.85, 0.75 + random() * 0.5);
      dummy.updateMatrix();
      hairs.setMatrixAt(i, dummy.matrix);
    }
    hairs.instanceMatrix.needsUpdate = true;
    hairs.castShadow = true;
    hairs.receiveShadow = true;
    parent.add(hairs);
    return hairs;
  }

  function addSmile(THREE, parent, material) {
    const shape = new THREE.Shape();
    shape.moveTo(-0.225, 0.025);
    shape.bezierCurveTo(-0.17, -0.16, -0.07, -0.225, 0, -0.225);
    shape.bezierCurveTo(0.105, -0.225, 0.19, -0.13, 0.225, 0.025);
    shape.bezierCurveTo(0.13, 0.09, -0.13, 0.09, -0.225, 0.025);
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape, 32), material);
    mesh.position.set(0, -0.285, 0.62);
    parent.add(mesh);
    return mesh;
  }

  function addBrow(THREE, parent, material, x, direction) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.095, 0, 0),
      new THREE.Vector3(0, 0.04 * direction, 0),
      new THREE.Vector3(0.095, 0, 0)
    );
    const brow = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.019, 8, false), material);
    brow.position.set(x, 0.335, 0.59);
    parent.add(brow);
    return brow;
  }

  function addWhisker(THREE, parent, material, side, row) {
    const y = -0.145 + row * 0.055;
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(side * 0.19, y, 0.61),
      new THREE.Vector3(side * 0.30, y + (row - 0.5) * 0.035, 0.63),
      new THREE.Vector3(side * 0.40, y + (row - 0.5) * 0.075, 0.59)
    );
    const line = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.0055, 6, false), material);
    parent.add(line);
    return line;
  }

  function buildModel(THREE, scene) {
    const fur = makeMaterial(THREE, 0xfffefa, 0.28, { clearcoat: 0.12, clearcoatRoughness: 0.72 });
    const furShadow = makeMaterial(THREE, 0xe9eee9, 0.42);
    const innerEar = makeMaterial(THREE, 0xf28a9a, 0.4, { clearcoat: 0.18 });
    const pawPink = makeMaterial(THREE, 0xf3a2ad, 0.42, { clearcoat: 0.22 });
    const blush = makeMaterial(THREE, 0xf49ca8, 0.55, { transparent: true, opacity: 0.72, depthWrite: false });
    const dark = makeMaterial(THREE, 0x241a24, 0.16);
    const iris = makeMaterial(THREE, 0x168bd0, 0.16, { metalness: 0.025, clearcoat: 0.9, clearcoatRoughness: 0.08, emissive: 0x062b55, emissiveIntensity: 0.12 });
    const pupil = makeMaterial(THREE, 0x17131b, 0.08, { clearcoat: 0.9, clearcoatRoughness: 0.06 });
    const eyeRim = makeMaterial(THREE, 0x302d3a, 0.22);
    const eyeSparkle = makeMaterial(THREE, 0xffffff, 0.06, { emissive: 0xffffff, emissiveIntensity: 0.18, clearcoat: 1 });
    const glint = makeMaterial(THREE, 0xffffff, 0.12, { emissive: 0x444444, emissiveIntensity: 0.22 });
    const noseMat = makeMaterial(THREE, 0xe98991, 0.3);
    const mouthMat = makeMaterial(THREE, 0x963d4c, 0.42);
    const tongueMat = makeMaterial(THREE, 0xff8999, 0.42);
    const whiskerMat = makeMaterial(THREE, 0xb9c7bd, 0.72);
    const gold = makeMaterial(THREE, 0xffcb62, 0.32, { emissive: 0x422400, emissiveIntensity: 0.14 });

    const root = new THREE.Group();
    scene.add(root);

    const torso = new THREE.Group();
    root.add(torso);
    addSphere(THREE, torso, fur, [0, 1.02, 0], [0.72, 0.69, 0.53], 56);
    addFurLayer(THREE, torso, [0, 1.02, 0], [0.718, 0.688, 0.528], 1250, 112);
    addSphere(THREE, torso, furShadow, [0, 1.49, 0.035], [0.44, 0.32, 0.40], 36);

    // A softly rounded energy emblem keeps Tepcon's identity without lettering.
    const bolt = new THREE.Shape();
    bolt.moveTo(0.055, 0.22);
    bolt.lineTo(-0.095, 0.015);
    bolt.lineTo(-0.005, 0.015);
    bolt.lineTo(-0.075, -0.20);
    bolt.lineTo(0.11, 0.045);
    bolt.lineTo(0.025, 0.045);
    bolt.closePath();
    const boltMesh = new THREE.Mesh(new THREE.ShapeGeometry(bolt), gold);
    boltMesh.position.set(0, 1.18, 0.50);
    boltMesh.scale.set(0.72, 0.72, 0.72);
    torso.add(boltMesh);

    const tail = new THREE.Group();
    tail.position.set(0.54, 0.93, -0.31);
    torso.add(tail);
    addSphere(THREE, tail, fur, [0, 0, 0], [0.235, 0.235, 0.22], 32);
    addSphere(THREE, tail, furShadow, [-0.025, 0.025, 0.13], [0.115, 0.12, 0.07], 24);

    const legs = [];
    [-1, 1].forEach(function (side) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.29, 0.63, 0.015);
      torso.add(leg);
      addSphere(THREE, leg, furShadow, [0, -0.18, 0], [0.235, 0.35, 0.23], 32);
      addSphere(THREE, leg, fur, [0, -0.405, 0.135], [0.275, 0.205, 0.315], 36);
      // Tiny paw pads peek out naturally when the feet lift.
      addSphere(THREE, leg, pawPink, [-0.075, -0.455, 0.414], [0.045, 0.033, 0.018], 18);
      addSphere(THREE, leg, pawPink, [0.075, -0.455, 0.414], [0.045, 0.033, 0.018], 18);
      legs.push(leg);
    });

    const arms = [];
    [-1, 1].forEach(function (side) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.54, 1.39, 0.02);
      arm.rotation.z = side * -0.42;
      torso.add(arm);
      addSphere(THREE, arm, fur, [0, -0.205, 0], [0.205, 0.37, 0.21], 32);
      addSphere(THREE, arm, fur, [side * 0.012, -0.425, 0.035], [0.22, 0.22, 0.215], 30);
      addSphere(THREE, arm, pawPink, [side * 0.012, -0.435, 0.225], [0.075, 0.055, 0.018], 20);
      arms.push(arm);
    });

    const head = new THREE.Group();
    head.position.set(0, 2.22, 0.07);
    root.add(head);
    addSphere(THREE, head, fur, [0, 0, 0], [0.91, 0.82, 0.73], 72);
    addFurLayer(THREE, head, [0, 0, 0], [0.907, 0.817, 0.727], 2200, 225);
    // Soft cheek fluff adds a rounder silhouette without changing the familiar face.
    addSphere(THREE, head, fur, [-0.60, -0.19, 0.33], [0.19, 0.20, 0.20], 28);
    addSphere(THREE, head, fur, [0.60, -0.19, 0.33], [0.19, 0.20, 0.20], 28);

    const ears = [];
    [-1, 1].forEach(function (side) {
      const ear = new THREE.Group();
      ear.position.set(side * 0.36, 0.62, -0.035);
      ear.rotation.z = side * -0.13;
      ear.rotation.x = -0.035;
      head.add(ear);
      addSphere(THREE, ear, fur, [0, 0.57, 0], [0.255, 0.88, 0.19], 56);
      addFurLayer(THREE, ear, [0, 0.57, 0], [0.253, 0.875, 0.188], 300, 330 + side);
      addSphere(THREE, ear, innerEar, [0, 0.58, 0.166], [0.158, 0.69, 0.036], 48);
      ears.push(ear);
    });

    const eyes = [];
    const brows = [];
    const eyeBaseX = [];
    [-1, 1].forEach(function (side) {
      const eye = new THREE.Group();
      eye.position.set(side * 0.345, 0.075, 0.652);
      head.add(eye);
      addSphere(THREE, eye, eyeRim, [0, 0, 0], [0.153, 0.205, 0.064], 56);
      addSphere(THREE, eye, dark, [0, 0, 0.024], [0.140, 0.190, 0.061], 56);
      addSphere(THREE, eye, iris, [0, -0.004, 0.071], [0.119, 0.157, 0.040], 56);
      addSphere(THREE, eye, pupil, [0, 0.004, 0.101], [0.079, 0.119, 0.027], 48);
      addSphere(THREE, eye, eyeSparkle, [-0.046, 0.083, 0.127], [0.039, 0.052, 0.016], 32);
      addSphere(THREE, eye, eyeSparkle, [0.052, -0.050, 0.128], [0.020, 0.027, 0.011], 24);
      addSphere(THREE, eye, eyeSparkle, [-0.065, -0.092, 0.112], [0.010, 0.013, 0.007], 18);
      eyes.push(eye);
      eyeBaseX.push(side * 0.345);
      brows.push(addBrow(THREE, head, furShadow, side * 0.30, side));
    });

    const muzzle = new THREE.Group();
    muzzle.position.set(0, -0.15, 0);
    head.add(muzzle);
    addSphere(THREE, muzzle, fur, [-0.11, -0.12, 0.59], [0.19, 0.14, 0.11], 32);
    addSphere(THREE, muzzle, fur, [0.11, -0.12, 0.59], [0.19, 0.14, 0.11], 32);
    const nose = addSphere(THREE, muzzle, noseMat, [0, -0.055, 0.765], [0.075, 0.052, 0.045], 32);
    addSphere(THREE, muzzle, glint, [-0.022, -0.035, 0.802], [0.018, 0.012, 0.008], 18);
    const mouth = addSmile(THREE, muzzle, mouthMat);
    const tongue = addSphere(THREE, muzzle, tongueMat, [0, -0.385, 0.652], [0.052, 0.022, 0.012], 24);
    const whiskers = [];
    [-1, 1].forEach(function (side) {
      whiskers.push(addWhisker(THREE, muzzle, whiskerMat, side, 0));
      whiskers.push(addWhisker(THREE, muzzle, whiskerMat, side, 1));
    });

    const cheeks = [];
    [-1, 1].forEach(function (side) {
      cheeks.push(addSphere(THREE, head, blush, [side * 0.535, -0.205, 0.535], [0.125, 0.068, 0.035], 28));
    });

    const shadow = addSphere(
      THREE, scene,
      new THREE.MeshBasicMaterial({ color: 0x142219, transparent: true, opacity: 0.14, depthWrite: false }),
      [0, 0.025, -0.015], [0.62, 0.035, 0.39], 36
    );
    shadow.castShadow = false;

    return {
      root: root, torso: torso, head: head, ears: ears, arms: arms, legs: legs,
      eyes: eyes, eyeBaseX: eyeBaseX, brows: brows, mouth: mouth, tongue: tongue,
      nose: nose, cheeks: cheeks, tail: tail, whiskers: whiskers, shadow: shadow
    };
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function smoothstep(edge0, edge1, value) {
    const x = clamp((value - edge0) / (edge1 - edge0), 0, 1);
    return x * x * (3 - 2 * x);
  }

  function pulse(time, period, center, width) {
    const phase = ((time % period) + period) % period / period;
    let distance = Math.abs(phase - center);
    distance = Math.min(distance, 1 - distance);
    return 1 - smoothstep(width * 0.35, width, distance);
  }

  function makePose(t, gesture, gestureTime, mood, speaking) {
    const breath = Math.sin(t * 2.05);
    const pose = {
      rootX: 0.012 * Math.sin(t * 0.72),
      rootY: 0.026 * Math.sin(t * 2.15),
      rootZ: 0.012 * Math.sin(t * 1.45),
      rootYaw: 0.055 * Math.sin(t * 0.48),
      rootSide: 0,
      bodyX: 1 + 0.006 * breath,
      bodyY: 1 + 0.012 * breath,
      headX: 0.012 * Math.sin(t * 1.15),
      headY: 0.10 * Math.sin(t * 0.72),
      headZ: 0.025 * Math.sin(t * 1.2),
      earLeftZ: 0.13 + 0.055 * Math.sin(t * 2.35),
      earRightZ: -0.13 + 0.06 * Math.sin(t * 2.05 + 0.8),
      earLeftX: -0.035 + 0.035 * Math.sin(t * 2.0 + 0.5),
      earRightX: -0.035 + 0.032 * Math.sin(t * 1.8 + 1.1),
      armLeftZ: -0.42 + 0.075 * Math.sin(t * 1.9),
      armRightZ: 0.42 + 0.08 * Math.sin(t * 1.75 + 1.4),
      armLeftX: 0,
      armRightX: 0,
      legLeftX: 0.035 * Math.sin(t * 2.4),
      legRightX: -0.035 * Math.sin(t * 2.4),
      tailY: 0.08 * Math.sin(t * 2.2),
      tailZ: 0.08 * Math.sin(t * 2.6),
      eyeY: mood === 'surprised' ? 1.18 : 1,
      eyeLookX: 0,
      mouthY: mood === 'surprised' ? 1.28 : 0.95,
      tongueY: 0.65,
      noseX: 0.008 * Math.sin(t * 8.0),
      cheekOpacity: /happy|excited|shy|playful/.test(mood) ? 0.78 : 0.42
    };

    let bounce = 0;
    if (gesture === 'hop' || gesture === 'happy-hop' || gesture === 'tiny-hop' || gesture === 'big-bounce' || gesture === 'boing') {
      const height = gesture === 'big-bounce' ? 0.43 : gesture === 'tiny-hop' ? 0.13 : gesture === 'boing' ? 0.32 : 0.24;
      bounce = height * pulse(gestureTime, gesture === 'big-bounce' ? 1.9 : 1.55, 0.22, 0.16);
    } else if (gesture === 'double-hop') {
      bounce = 0.26 * (pulse(gestureTime, 2.15, 0.18, 0.13) + 0.82 * pulse(gestureTime, 2.15, 0.40, 0.12));
    } else if (gesture === 'high-hop') {
      bounce = 0.48 * pulse(gestureTime, 1.85, 0.22, 0.15);
    } else if (gesture === 'side-hop') {
      bounce = 0.25 * pulse(gestureTime, 1.65, 0.23, 0.16);
      pose.rootSide = 0.11 * Math.sin(gestureTime * 5.1);
      pose.rootZ += 0.09 * Math.sin(gestureTime * 5.1);
    } else if (gesture === 'squat-bounce') {
      bounce = 0.15 * pulse(gestureTime, 1.75, 0.24, 0.18);
      pose.bodyY -= 0.055 * (1 - pulse(gestureTime, 1.75, 0.24, 0.18));
    } else if (gesture === 'happy-dance') {
      bounce = 0.13 * (0.5 + 0.5 * Math.sin(gestureTime * 5.8));
      pose.rootZ += 0.10 * Math.sin(gestureTime * 5.8);
    } else if (gesture === 'cheer') {
      bounce = 0.22 * pulse(gestureTime, 1.9, 0.25, 0.18);
    } else if (gesture === 'giggle') {
      bounce = 0.045 + 0.045 * Math.max(0, Math.sin(gestureTime * 8));
      pose.headX = 0.20;
      pose.headZ += 0.06 * Math.sin(gestureTime * 8);
      pose.mouthY = 1.45;
      pose.eyeY = 0.58;
    } else if (gesture === 'float' || gesture === 'hover') {
      pose.rootY += 0.075 + 0.07 * Math.sin(gestureTime * 1.7);
      pose.earLeftZ += 0.035 * Math.sin(gestureTime * 1.1);
      pose.earRightZ -= 0.035 * Math.sin(gestureTime * 1.1 + 0.5);
    }

    pose.rootY += bounce;
    if (bounce > 0.04) {
      pose.bodyY -= 0.055 * (bounce / 0.48);
      pose.bodyX += 0.025 * (bounce / 0.48);
      pose.legLeftX -= 0.12 * (bounce / 0.48);
      pose.legRightX -= 0.12 * (bounce / 0.48);
      pose.armLeftZ -= 0.18 * (bounce / 0.48);
      pose.armRightZ += 0.18 * (bounce / 0.48);
    }

    switch (gesture) {
      case 'wave':
      case 'greeting':
      case 'paw-wave':
        pose.armRightZ = 2.20 + 0.25 * Math.sin(gestureTime * 8.5);
        pose.armRightX = -0.14;
        pose.headZ += 0.045;
        pose.earRightZ -= 0.08 * Math.sin(gestureTime * 8.5);
        break;
      case 'clap':
        pose.armLeftZ = -1.10 + 0.14 * Math.sin(gestureTime * 7);
        pose.armRightZ = 1.10 - 0.14 * Math.sin(gestureTime * 7);
        pose.rootY += 0.025 * Math.max(0, Math.sin(gestureTime * 7));
        break;
      case 'heart-hands':
        pose.armLeftZ = -0.95;
        pose.armRightZ = 0.95;
        pose.headZ = 0.075;
        pose.cheekOpacity = 0.95;
        break;
      case 'paw-cheek':
        pose.armRightZ = 1.55;
        pose.headZ = 0.15;
        pose.headY = -0.13;
        pose.cheekOpacity = 0.95;
        break;
      case 'wiggle':
      case 'shimmy':
      case 'swing':
        pose.rootZ += 0.12 * Math.sin(gestureTime * 5.5);
        pose.rootYaw += 0.16 * Math.sin(gestureTime * 4.7);
        pose.armLeftZ += 0.20 * Math.sin(gestureTime * 6.2);
        pose.armRightZ -= 0.20 * Math.sin(gestureTime * 6.2 + 0.6);
        break;
      case 'sway':
        pose.rootZ += 0.09 * Math.sin(gestureTime * 2.8);
        pose.headZ -= 0.06 * Math.sin(gestureTime * 2.8);
        break;
      case 'excited-shake':
        pose.rootZ += 0.035 * Math.sin(gestureTime * 13);
        pose.headZ += 0.075 * Math.sin(gestureTime * 13);
        pose.earLeftZ += 0.14 * Math.sin(gestureTime * 12);
        pose.earRightZ -= 0.14 * Math.sin(gestureTime * 12 + 0.5);
        pose.cheekOpacity = 0.98;
        break;
      case 'tiptoe':
        pose.rootY += 0.06 + 0.018 * Math.sin(gestureTime * 3.5);
        pose.legLeftX = -0.18;
        pose.legRightX = -0.18;
        pose.headX -= 0.035;
        break;
      case 'twist':
        pose.rootYaw += 0.23 * Math.sin(gestureTime * 3.0);
        pose.headY = 0.12 * Math.sin(gestureTime * 3.0 + 0.6);
        break;
      case 'spin':
        pose.rootYaw += smoothstep(0, 0.95, gestureTime) * Math.PI * 2;
        pose.armLeftZ = -1.25;
        pose.armRightZ = 1.25;
        break;
      case 'bow':
      case 'bounce-bow':
        pose.headX = 0.34 * pulse(gestureTime, 1.9, 0.42, 0.25);
        pose.rootX = 0.08 * pulse(gestureTime, 1.9, 0.42, 0.25);
        break;
      case 'curtsy':
        pose.rootX = 0.10;
        pose.rootZ = 0.06;
        pose.headX = 0.25;
        pose.armLeftZ = -0.95;
        pose.armRightZ = 0.95;
        break;
      case 'stretch':
      case 'stretch-yawn':
        pose.armLeftZ = -2.12;
        pose.armRightZ = 2.12;
        pose.bodyY = 1.065 + 0.012 * Math.sin(gestureTime * 2.8);
        pose.headX = -0.08;
        if (gesture === 'stretch-yawn') pose.mouthY = 1.55;
        break;
      case 'dash':
        pose.rootX = -0.16;
        pose.rootSide = 0.035 * Math.sin(gestureTime * 8);
        pose.armLeftZ = -0.9 + 0.24 * Math.sin(gestureTime * 8);
        pose.armRightZ = 0.9 - 0.24 * Math.sin(gestureTime * 8);
        break;
      case 'tilt-left':
        pose.headZ = -0.22;
        pose.headY = -0.10;
        break;
      case 'tilt-right':
        pose.headZ = 0.22;
        pose.headY = 0.10;
        break;
      case 'peek':
      case 'curious-peek':
        pose.rootSide = 0.055 * Math.sin(gestureTime * 2.2);
        pose.headY = 0.30 * Math.sin(gestureTime * 2.2);
        pose.headZ = 0.13;
        pose.earLeftZ += 0.10;
        pose.eyeLookX = 0.7;
        break;
      case 'look-around':
        pose.headY = 0.34 * Math.sin(gestureTime * 1.8);
        pose.eyeLookX = 0.8 * Math.sin(gestureTime * 1.8);
        break;
      case 'look-up':
        pose.headX = -0.18;
        pose.eyeY = 1.08;
        break;
      case 'listening':
        pose.headZ = 0.14;
        pose.headY = -0.16;
        pose.earRightZ -= 0.15;
        break;
      case 'think-tilt':
        pose.headZ = -0.16;
        pose.headY = 0.12;
        pose.eyeLookX = -0.65;
        break;
      case 'sleepy':
        pose.headX = 0.14;
        pose.eyeY = 0.46 + 0.07 * Math.sin(gestureTime * 1.4);
        pose.earLeftZ -= 0.12;
        pose.earRightZ += 0.12;
        break;
      case 'shy':
        pose.headZ = 0.18;
        pose.headY = -0.15;
        pose.armLeftZ = -0.72;
        pose.armRightZ = 0.72;
        pose.cheekOpacity = 1;
        break;
      case 'pout':
        pose.headX = 0.12;
        pose.headZ = -0.04;
        pose.mouthY = 0.56;
        pose.cheekOpacity = 0.55;
        break;
      case 'surprise':
        pose.rootY += 0.09 * pulse(gestureTime, 2.0, 0.2, 0.18);
        pose.eyeY = 1.26;
        pose.mouthY = 1.52;
        pose.earLeftZ += 0.18;
        pose.earRightZ -= 0.18;
        break;
      case 'nose-wiggle':
        pose.noseX += 0.025 * Math.sin(gestureTime * 15);
        pose.headX = 0.035 * Math.sin(gestureTime * 5);
        break;
      case 'ear-twitch':
        pose.earLeftZ += 0.19 * Math.sin(gestureTime * 10) * Math.max(0, 1 - gestureTime / 2.7);
        pose.earRightZ -= 0.13 * Math.sin(gestureTime * 8 + 0.7) * Math.max(0, 1 - gestureTime / 2.7);
        break;
      case 'ear-perk':
        pose.earLeftX = -0.22 + 0.025 * Math.sin(gestureTime * 2);
        pose.earRightX = -0.22 + 0.025 * Math.sin(gestureTime * 2 + 0.4);
        pose.headY = -0.08;
        break;
      case 'tail-wag':
        pose.tailY = 0.50 * Math.sin(gestureTime * 7);
        pose.tailZ = 0.24 * Math.sin(gestureTime * 7 + 0.5);
        break;
      case 'scoot':
        pose.rootSide = 0.10 * Math.sin(gestureTime * 4);
        pose.legLeftX = 0.20 * Math.sin(gestureTime * 4);
        pose.legRightX = -0.20 * Math.sin(gestureTime * 4);
        break;
      case 'proud':
        pose.headX = -0.11;
        pose.rootX = -0.025;
        pose.armLeftZ = -0.22;
        pose.armRightZ = 0.22;
        break;
      case 'happy-dance':
        pose.armLeftZ = -1.15 + 0.24 * Math.sin(gestureTime * 5.8);
        pose.armRightZ = 1.15 - 0.24 * Math.sin(gestureTime * 5.8);
        break;
    }

    if (speaking) {
      pose.mouthY = Math.max(pose.mouthY, 1.0 + 0.22 * Math.max(0, Math.sin(t * 10.5)));
      pose.headX += 0.018 * Math.sin(t * 5.2);
      pose.rootY += 0.018 * Math.max(0, Math.sin(t * 6.2));
    }
    if (mood === 'thinking' || mood === 'curious') {
      pose.headZ -= 0.035;
      pose.eyeLookX = Math.max(pose.eyeLookX, 0.35);
    }
    if (mood === 'concerned' || mood === 'serious') {
      pose.eyeY = Math.min(pose.eyeY, 0.92);
      pose.cheekOpacity = 0.3;
    }
    if (mood === 'shy') pose.cheekOpacity = Math.max(pose.cheekOpacity, 0.95);

    return pose;
  }

  function init(container, card) {
    return loadThree().then(function (THREE) {
      if (!container || !container.isConnected) return false;
      const canvas = document.createElement('canvas');
      canvas.className = 'tepcon-3d-canvas';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', '白くて丸い、表情豊かなうさぎのテプコン。耳・目・ほっぺ・手足・しっぽが自然に動く3Dモデル');

      const renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
        premultipliedAlpha: true,
        stencil: false,
        depth: true
      });
      // Render at high device-pixel density so the mascot stays crisp on Retina phones.
      renderer.setPixelRatio(Math.min(Math.max(global.devicePixelRatio || 1, 1.75), 2.5));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.28;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setClearColor(0x000000, 0);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 60);
      camera.position.set(0, 2.24, 6.95);
      camera.lookAt(0, 2.05, 0);

      scene.add(new THREE.HemisphereLight(0xfffdfb, 0xa8b8ac, 2.15));
      const key = new THREE.DirectionalLight(0xfff8f0, 3.05);
      key.position.set(-3.8, 6.5, 5.5);
      key.castShadow = true;
      key.shadow.mapSize.set(1024, 1024);
      key.shadow.camera.near = 0.5;
      key.shadow.camera.far = 18;
      key.shadow.camera.left = -4;
      key.shadow.camera.right = 4;
      key.shadow.camera.top = 5;
      key.shadow.camera.bottom = -2;
      key.shadow.bias = -0.00012;
      scene.add(key);
      const fill = new THREE.DirectionalLight(0xe3edff, 1.05);
      fill.position.set(4.8, 3.4, 3.2);
      scene.add(fill);
      const rim = new THREE.DirectionalLight(0xffe9f0, 1.55);
      rim.position.set(1.2, 4.8, -4.5);
      scene.add(rim);
      const soft = new THREE.PointLight(0xffd9e8, 0.52, 8);
      soft.position.set(0, 2.2, 4.2);
      scene.add(soft);

      const rig = buildModel(THREE, scene);
      const resize = function () {
        const rect = container.getBoundingClientRect();
        const width = Math.max(1, Math.round(rect.width || 86));
        const height = Math.max(1, Math.round(rect.height || 98));
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      };
      resize();
      container.replaceChildren(canvas);
      container.dataset.webgl3d = 'ready';

      let frame = 0;
      let disposed = false;
      let lastGesture = null;
      let gestureStartedAt = 0;
      let poseState = null;
      const clock = new THREE.Clock();

      function render() {
        if (disposed || document.visibilityState === 'hidden' || !container.isConnected) {
          frame = 0;
          return;
        }

        const dt = Math.min(0.05, Math.max(0.001, clock.getDelta()));
        const t = clock.elapsedTime;
        const gesture = String(card.dataset.gesture || 'idle');
        const mood = String(card.dataset.mood || 'happy');
        const speaking = card.classList.contains('is-speaking');

        if (gesture !== lastGesture) {
          lastGesture = gesture;
          gestureStartedAt = t;
        }
        const gestureTime = Math.max(0, t - gestureStartedAt);
        const target = makePose(t, gesture, gestureTime, mood, speaking);

        // Smoothly ease between gestures so no pose snaps or mechanical starts/stops.
        if (!poseState) poseState = Object.assign({}, target);
        const follow = 1 - Math.exp(-dt * 9.5);
        Object.keys(target).forEach(function (key) {
          poseState[key] += (target[key] - poseState[key]) * follow;
        });

        rig.root.position.set(poseState.rootSide, poseState.rootY, 0);
        rig.root.rotation.set(poseState.rootX, poseState.rootYaw, poseState.rootZ);
        rig.torso.scale.set(poseState.bodyX, poseState.bodyY, 1);
        rig.head.rotation.set(poseState.headX, poseState.headY, poseState.headZ);

        rig.ears[0].rotation.set(poseState.earLeftX, 0, poseState.earLeftZ);
        rig.ears[1].rotation.set(poseState.earRightX, 0, poseState.earRightZ);
        rig.arms[0].rotation.set(poseState.armLeftX, 0, poseState.armLeftZ);
        rig.arms[1].rotation.set(poseState.armRightX, 0, poseState.armRightZ);
        rig.legs[0].rotation.x = poseState.legLeftX;
        rig.legs[1].rotation.x = poseState.legRightX;
        rig.tail.rotation.set(0, poseState.tailY, poseState.tailZ);
        rig.eyes.forEach(function (eye, index) {
          eye.scale.y = poseState.eyeY;
          eye.position.x = rig.eyeBaseX[index] + poseState.eyeLookX * 0.027;
        });

        const blinkPhase = t % 5.4;
        const blinkOne = Math.max(0, 1 - Math.abs(blinkPhase - 2.15) / 0.085);
        const blinkTwo = Math.max(0, 1 - Math.abs(blinkPhase - 2.31) / 0.075);
        const blink = Math.max(blinkOne, blinkTwo);
        rig.eyes[0].scale.y *= 1 - blink * 0.91;
        rig.eyes[1].scale.y *= 1 - blink * 0.91;
        if (mood === 'wink') rig.eyes[1].scale.y *= 0.18;

        rig.mouth.scale.y = poseState.mouthY;
        rig.tongue.scale.y = poseState.tongueY + Math.max(0, poseState.mouthY - 1.1) * 0.2;
        rig.nose.position.x = poseState.noseX;
        rig.cheeks.forEach(function (cheek) {
          cheek.material.opacity = poseState.cheekOpacity;
          const blushScale = 0.96 + poseState.cheekOpacity * 0.1;
          cheek.scale.set(0.125 * blushScale, 0.068 * blushScale, 0.035);
        });

        if (mood === 'concerned' || mood === 'serious') {
          rig.brows[0].rotation.z = 0.20;
          rig.brows[1].rotation.z = -0.20;
        } else if (mood === 'curious' || mood === 'thinking') {
          rig.brows[0].rotation.z = -0.15;
          rig.brows[1].rotation.z = 0.045;
        } else if (mood === 'surprised') {
          rig.brows[0].position.y = 0.365;
          rig.brows[1].position.y = 0.365;
          rig.brows[0].rotation.z = 0.06;
          rig.brows[1].rotation.z = -0.06;
        } else {
          rig.brows[0].position.y = 0.335;
          rig.brows[1].position.y = 0.335;
          rig.brows[0].rotation.z = 0;
          rig.brows[1].rotation.z = 0;
        }

        const hopHeight = Math.max(0, poseState.rootY - 0.035);
        rig.shadow.scale.x = 1 - Math.min(0.34, hopHeight * 0.72);
        rig.shadow.scale.z = 1 - Math.min(0.20, hopHeight * 0.34);
        rig.shadow.material.opacity = 0.14 - Math.min(0.075, hopHeight * 0.16);

        renderer.render(scene, camera);
        frame = global.requestAnimationFrame(render);
      }

      function onVisibility() {
        if (document.visibilityState === 'hidden') {
          if (frame) global.cancelAnimationFrame(frame);
          frame = 0;
        } else if (!frame && !disposed) {
          clock.start();
          lastGesture = null;
          frame = global.requestAnimationFrame(render);
        }
      }

      document.addEventListener('visibilitychange', onVisibility);
      global.addEventListener('resize', resize, { passive: true });
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(resize);
        observer.observe(container);
      }
      frame = global.requestAnimationFrame(render);

      container.dataset.motion = 'reference-bunny-plush-fur-blue-eyes-retina-soft-shadows-52-gestures';
      card.dataset.character3d = 'ready';
      return true;
    }).catch(function (error) {
      if (global.console && console.warn) console.warn('Tepcon WebGL 3D initialization failed; CSS 3D fallback remains active.', error);
      if (container) container.dataset.webgl3d = 'fallback';
      return false;
    });
  }

  global.PGM_INIT_TEPCON_3D = init;
})(window);
