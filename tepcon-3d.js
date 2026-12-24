/* Tepcon articulated 3D character. Three.js is loaded lazily; the original DOM mascot remains as an offline fallback. */
(function (global) {
  'use strict';

  const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
  let threePromise = null;

  function loadThree() {
    if (!threePromise) threePromise = import(THREE_URL);
    return threePromise;
  }

  function makeMaterial(THREE, color, roughness, extra) {
    return new THREE.MeshStandardMaterial(Object.assign({
      color: color,
      roughness: roughness == null ? 0.38 : roughness,
      metalness: 0.015
    }, extra || {}));
  }

  function addSphere(THREE, parent, material, position, scale, segments) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, segments || 32, Math.max(16, (segments || 32) >> 1)),
      material
    );
    mesh.position.set(position[0], position[1], position[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  function addSmile(THREE, parent, material) {
    const shape = new THREE.Shape();
    shape.moveTo(-0.225, 0.025);
    shape.bezierCurveTo(-0.17, -0.16, -0.07, -0.225, 0, -0.225);
    shape.bezierCurveTo(0.105, -0.225, 0.19, -0.13, 0.225, 0.025);
    shape.bezierCurveTo(0.13, 0.09, -0.13, 0.09, -0.225, 0.025);
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape, 28), material);
    mesh.position.set(0, -0.285, 0.62);
    mesh.scale.set(1, 1, 1);
    parent.add(mesh);
    return mesh;
  }

  function addBrow(THREE, parent, material, x, direction) {
    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(-0.095, 0, 0),
      new THREE.Vector3(0, 0.035 * direction, 0),
      new THREE.Vector3(0.095, 0, 0)
    );
    const brow = new THREE.Mesh(new THREE.TubeGeometry(curve, 12, 0.018, 7, false), material);
    brow.position.set(x, 0.315, 0.575);
    parent.add(brow);
    return brow;
  }

  function buildModel(THREE, scene) {
    const fur = makeMaterial(THREE, 0xf8faf7, 0.3);
    const furShadow = makeMaterial(THREE, 0xe4eae5, 0.42);
    const pink = makeMaterial(THREE, 0xf26a78, 0.42);
    const blush = makeMaterial(THREE, 0xf5a2aa, 0.5, { transparent: true, opacity: 0.72 });
    const dark = makeMaterial(THREE, 0x202328, 0.24);
    const glint = makeMaterial(THREE, 0xffffff, 0.16, { emissive: 0x222222 });
    const mouthMat = makeMaterial(THREE, 0xa92739, 0.36);
    const tongueMat = makeMaterial(THREE, 0xff7e89, 0.42);
    const gold = makeMaterial(THREE, 0xffc94f, 0.3, { emissive: 0x3b2100, emissiveIntensity: 0.18 });

    const root = new THREE.Group();
    scene.add(root);

    const torso = new THREE.Group();
    root.add(torso);
    addSphere(THREE, torso, fur, [0, 1.12, 0], [0.64, 0.76, 0.47], 40);
    addSphere(THREE, torso, furShadow, [0, 1.49, 0.03], [0.43, 0.31, 0.39], 32);

    // A small lightning emblem keeps the energy motif but removes all brand lettering.
    const bolt = new THREE.Shape();
    bolt.moveTo(0.055, 0.22);
    bolt.lineTo(-0.095, 0.015);
    bolt.lineTo(-0.005, 0.015);
    bolt.lineTo(-0.075, -0.20);
    bolt.lineTo(0.11, 0.045);
    bolt.lineTo(0.025, 0.045);
    bolt.closePath();
    const boltMesh = new THREE.Mesh(new THREE.ShapeGeometry(bolt), gold);
    boltMesh.position.set(0, 1.18, 0.49);
    boltMesh.scale.set(0.72, 0.72, 0.72);
    torso.add(boltMesh);

    // Soft round tail behind the body.
    addSphere(THREE, torso, fur, [0.53, 0.92, -0.32], [0.23, 0.23, 0.22], 28);

    const legs = [];
    [-1, 1].forEach(function (side) {
      const leg = new THREE.Group();
      leg.position.set(side * 0.29, 0.63, 0.015);
      torso.add(leg);
      addSphere(THREE, leg, furShadow, [0, -0.18, 0], [0.235, 0.35, 0.23], 28);
      addSphere(THREE, leg, fur, [0, -0.405, 0.135], [0.275, 0.205, 0.315], 32);
      legs.push(leg);
    });

    const arms = [];
    [-1, 1].forEach(function (side) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.54, 1.39, 0.02);
      arm.rotation.z = side * -0.42;
      torso.add(arm);
      addSphere(THREE, arm, fur, [0, -0.205, 0], [0.205, 0.37, 0.21], 28);
      addSphere(THREE, arm, fur, [side * 0.012, -0.425, 0.035], [0.22, 0.22, 0.215], 28);
      arms.push(arm);
    });

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 2.12, 0.055);
    root.add(headPivot);
    addSphere(THREE, headPivot, fur, [0, 0, 0], [0.79, 0.72, 0.665], 48);

    const ears = [];
    [-1, 1].forEach(function (side) {
      const ear = new THREE.Group();
      ear.position.set(side * 0.31, 0.565, -0.015);
      ear.rotation.z = side * -0.13;
      ear.rotation.x = -0.035;
      headPivot.add(ear);
      addSphere(THREE, ear, fur, [0, 0.47, 0], [0.235, 0.72, 0.17], 36);
      addSphere(THREE, ear, pink, [0, 0.48, 0.151], [0.135, 0.55, 0.035], 32);
      ears.push(ear);
    });

    const eyes = [];
    const brows = [];
    [-1, 1].forEach(function (side) {
      const eye = new THREE.Group();
      eye.position.set(side * 0.295, 0.085, 0.57);
      headPivot.add(eye);
      addSphere(THREE, eye, dark, [0, 0, 0], [0.087, 0.145, 0.055], 28);
      addSphere(THREE, eye, glint, [-0.022, 0.055, 0.049], [0.027, 0.044, 0.018], 20);
      eyes.push(eye);
      brows.push(addBrow(THREE, headPivot, furShadow, side * 0.295, side));
    });

    const muzzle = new THREE.Group();
    muzzle.position.set(0, -0.11, 0);
    headPivot.add(muzzle);
    addSphere(THREE, muzzle, fur, [-0.105, -0.12, 0.565], [0.185, 0.135, 0.105], 28);
    addSphere(THREE, muzzle, fur, [0.105, -0.12, 0.565], [0.185, 0.135, 0.105], 28);
    addSphere(THREE, muzzle, dark, [0, -0.075, 0.68], [0.09, 0.065, 0.052], 24);
    const mouth = addSmile(THREE, muzzle, mouthMat);
    addSphere(THREE, muzzle, tongueMat, [0, -0.435, 0.627], [0.12, 0.052, 0.025], 24);

    const cheeks = [];
    [-1, 1].forEach(function (side) {
      cheeks.push(addSphere(THREE, headPivot, blush, [side * 0.51, -0.20, 0.49], [0.105, 0.055, 0.028], 24));
    });

    const shadow = addSphere(
      THREE, scene,
      new THREE.MeshBasicMaterial({ color: 0x142219, transparent: true, opacity: 0.16, depthWrite: false }),
      [0, 0.025, -0.015], [0.62, 0.035, 0.39], 32
    );
    shadow.castShadow = false;

    return { root: root, torso: torso, head: headPivot, ears: ears, arms: arms, legs: legs, eyes: eyes, brows: brows, mouth: mouth, cheeks: cheeks, shadow: shadow };
  }

  function init(container, card) {
    return loadThree().then(function (THREE) {
      if (!container || !container.isConnected) return false;
      const canvas = document.createElement('canvas');
      canvas.className = 'tepcon-3d-canvas';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', '白いうさぎのテプコン。耳・顔・手足が動く3Dモデル');

      const renderer = new THREE.WebGLRenderer({
        canvas: canvas,
        alpha: true,
        antialias: true,
        powerPreference: 'low-power',
        premultipliedAlpha: true
      });
      renderer.setPixelRatio(Math.min(global.devicePixelRatio || 1, 1.7));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.18;
      renderer.setClearColor(0x000000, 0);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 60);
      camera.position.set(0, 2.12, 8.15);
      camera.lookAt(0, 1.78, 0);

      scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa99d, 2.05));
      const key = new THREE.DirectionalLight(0xffffff, 2.7);
      key.position.set(-3.8, 6.5, 5.5);
      scene.add(key);
      const fill = new THREE.DirectionalLight(0xd7f4ff, 0.9);
      fill.position.set(4.8, 3.4, 3.2);
      scene.add(fill);
      const rim = new THREE.DirectionalLight(0xffffff, 1.25);
      rim.position.set(1.2, 4.8, -4.5);
      scene.add(rim);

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
      const clock = new THREE.Clock();
      function render() {
        if (disposed || document.visibilityState === 'hidden' || !container.isConnected) {
          frame = 0;
          return;
        }
        const t = clock.getElapsedTime();
        const gesture = String(card.dataset.gesture || 'idle');
        const mood = String(card.dataset.mood || 'happy');
        const speaking = card.classList.contains('is-speaking');

        let hop = 0.035 * Math.sin(t * 2.7);
        if (/double-hop|big-bounce|high-hop|boing|happy-hop/.test(gesture)) hop += Math.max(0, Math.sin(t * 8.2)) * 0.34;
        else if (/hop|bounce/.test(gesture)) hop += Math.max(0, Math.sin(t * 5.4)) * 0.24;
        else if (gesture === 'tiptoe' || gesture === 'stretch') hop += 0.08 + 0.035 * Math.sin(t * 4);
        else if (gesture === 'squat-bounce') hop += Math.sin(t * 5) * 0.06;
        if (speaking) hop += Math.max(0, Math.sin(t * 7.2)) * 0.065;

        rig.root.position.y = hop;
        rig.root.rotation.y = Math.sin(t * 0.72) * 0.20;
        rig.root.rotation.x = Math.sin(t * 1.1) * 0.025;
        rig.root.rotation.z = gesture === 'dash' ? -0.12 : Math.sin(t * 1.7) * 0.018;
        if (gesture === 'spin') rig.root.rotation.y += Math.sin(t * 2.4) * 0.9;
        if (gesture === 'twist' || gesture === 'swing') rig.root.rotation.y += Math.sin(t * 3.1) * 0.22;

        rig.torso.scale.y = 1 + Math.sin(t * 2.7) * 0.018;
        rig.head.rotation.y = Math.sin(t * 1.18) * 0.16;
        rig.head.rotation.z = Math.sin(t * 1.5) * 0.045;
        rig.head.rotation.x = gesture === 'bow' ? 0.34 : 0.018 * Math.sin(t * 1.6);
        if (gesture === 'tilt-left') rig.head.rotation.z -= 0.2;
        if (gesture === 'tilt-right') rig.head.rotation.z += 0.2;
        if (mood === 'thinking' || mood === 'curious') rig.head.rotation.z -= 0.045;

        rig.ears[0].rotation.z = 0.13 + Math.sin(t * 3.15) * 0.105;
        rig.ears[1].rotation.z = -0.13 + Math.sin(t * 2.65 + 1.1) * 0.105;
        if (gesture === 'wave' || gesture === 'excited-shake') {
          rig.ears[0].rotation.z -= 0.11 * Math.sin(t * 8);
          rig.ears[1].rotation.z += 0.11 * Math.sin(t * 8 + 0.6);
        }

        rig.arms[0].rotation.z = -0.42 + Math.sin(t * 2.25) * 0.22;
        rig.arms[1].rotation.z = 0.42 + Math.sin(t * 2.65 + 1.2) * 0.20;
        if (/wave|greeting/.test(gesture) || speaking) rig.arms[1].rotation.z = 2.35 + Math.sin(t * 9) * 0.24;
        if (gesture === 'stretch') {
          rig.arms[0].rotation.z = -2.35;
          rig.arms[1].rotation.z = 2.35;
        }
        if (gesture === 'swing' || gesture === 'shimmy' || gesture === 'wiggle') {
          rig.arms[0].rotation.z += Math.sin(t * 7) * 0.22;
          rig.arms[1].rotation.z -= Math.sin(t * 7 + 0.6) * 0.22;
        }

        rig.legs[0].rotation.x = Math.sin(t * 4.2) * 0.17 + (hop > 0.12 ? -0.18 : 0);
        rig.legs[1].rotation.x = Math.sin(t * 4.2 + Math.PI) * 0.17 + (hop > 0.12 ? -0.18 : 0);
        if (gesture === 'tiptoe') {
          rig.legs[0].rotation.x = -0.22;
          rig.legs[1].rotation.x = -0.22;
        }
        rig.shadow.scale.x = 1 - Math.min(0.32, hop * 0.62);
        rig.shadow.material.opacity = 0.16 - Math.min(0.07, hop * 0.12);

        const blinkPhase = t % 4.8;
        const blink = Math.max(0, 1 - Math.abs(blinkPhase - 4.18) / 0.11);
        const eyeHeight = (mood === 'surprised' ? 1.16 : 1) * (1 - blink * 0.9);
        rig.eyes.forEach(function (eye) { eye.scale.y = eyeHeight; });
        const mouthScale = speaking ? 1.0 + 0.24 * Math.max(0, Math.sin(t * 11)) : (mood === 'surprised' ? 1.35 : 0.92);
        rig.mouth.scale.y = mouthScale;
        rig.cheeks.forEach(function (cheek) {
          cheek.material.opacity = /happy|excited|shy|playful/.test(mood) ? 0.76 : 0.34;
        });
        if (mood === 'concerned' || mood === 'serious') {
          rig.brows[0].rotation.z = 0.23;
          rig.brows[1].rotation.z = -0.23;
        } else if (mood === 'curious' || mood === 'thinking') {
          rig.brows[0].rotation.z = -0.16;
          rig.brows[1].rotation.z = 0.05;
        } else {
          rig.brows[0].rotation.z = 0;
          rig.brows[1].rotation.z = 0;
        }

        renderer.render(scene, camera);
        frame = global.requestAnimationFrame(render);
      }

      function onVisibility() {
        if (document.visibilityState === 'hidden') {
          if (frame) global.cancelAnimationFrame(frame);
          frame = 0;
        } else if (!frame && !disposed) {
          clock.start();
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

      container.dataset.motion = 'ears-head-face-arms-legs';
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
