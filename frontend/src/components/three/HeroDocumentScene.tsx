import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Float, OrbitControls, RoundedBox } from '@react-three/drei';
import * as THREE from 'three';

function DocumentCluster() {
  const groupRef = useRef<THREE.Group>(null);
  const beamRef = useRef<THREE.Mesh>(null);
  const shieldRef = useRef<THREE.Mesh>(null);
  const ringRef = useRef<THREE.Mesh>(null);

  useFrame(({ clock, pointer }) => {
    const t = clock.getElapsedTime();
    if (groupRef.current) {
      groupRef.current.rotation.y = THREE.MathUtils.lerp(
        groupRef.current.rotation.y,
        pointer.x * 0.25 + Math.sin(t * 0.35) * 0.12,
        0.05,
      );
      groupRef.current.rotation.x = THREE.MathUtils.lerp(
        groupRef.current.rotation.x,
        -pointer.y * 0.14,
        0.05,
      );
    }
    if (beamRef.current) {
      beamRef.current.position.y = Math.sin(t * 1.9) * 1.1;
    }
    if (shieldRef.current) {
      shieldRef.current.rotation.y = t * 0.65;
      shieldRef.current.position.y = 0.65 + Math.sin(t * 1.3) * 0.12;
    }
    if (ringRef.current) {
      ringRef.current.rotation.z = t * 0.4;
      ringRef.current.rotation.x = Math.PI / 2.6 + Math.sin(t * 0.5) * 0.08;
    }
  });

  const particles = useMemo(() => {
    const count = 240;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      const angle = (i * 137.5 * Math.PI) / 180;
      const radius = 2.6 + ((i % 7) * 0.38);
      positions[idx] = Math.cos(angle) * radius;
      positions[idx + 1] = (((i % 19) - 9) / 9) * 2.4;
      positions[idx + 2] = Math.sin(angle) * radius;
    }
    return positions;
  }, []);

  return (
    <group ref={groupRef}>
      {/* Central floating academic manuscript */}
      <Float speed={1.5} rotationIntensity={0.2} floatIntensity={0.35}>
        <RoundedBox args={[1.9, 2.55, 0.1]} radius={0.08} smoothness={4}>
          <meshStandardMaterial
            color="#151e4d"
            metalness={0.35}
            roughness={0.35}
            emissive="#1e1b4b"
            emissiveIntensity={0.45}
          />
        </RoundedBox>

        {/* Manuscript header + paragraph bars */}
        <mesh position={[-0.2, 0.85, 0.065]}>
          <boxGeometry args={[1.1, 0.11, 0.02]} />
          <meshStandardMaterial color="#a78bfa" emissive="#7c3aed" emissiveIntensity={0.8} />
        </mesh>
        {[-0.25, 0.05, 0.35, -0.55, -0.85].map((y, idx) => (
          <mesh key={idx} position={[idx % 2 === 0 ? 0 : -0.1, y + 0.15, 0.065]}>
            <boxGeometry args={[idx === 2 ? 1.45 : 1.32, 0.065, 0.015]} />
            <meshStandardMaterial
              color={idx === 2 ? '#60a5fa' : '#475569'}
              emissive={idx === 2 ? '#3b82f6' : '#1e293b'}
              emissiveIntensity={idx === 2 ? 0.9 : 0.2}
            />
          </mesh>
        ))}

        {/* Animated scanning laser beam */}
        <mesh ref={beamRef} position={[0, 0, 0.1]}>
          <boxGeometry args={[2.15, 0.045, 0.04]} />
          <meshBasicMaterial color="#22d3ee" transparent opacity={0.9} />
        </mesh>
      </Float>

      {/* Floating side cards representing matched sources & citations */}
      <Float speed={1.8} rotationIntensity={0.3} floatIntensity={0.5}>
        <RoundedBox args={[0.95, 1.25, 0.06]} radius={0.06} position={[-1.95, -0.35, -0.35]} rotation={[0, 0.35, 0.08]}>
          <meshStandardMaterial color="#1e1b4b" metalness={0.4} roughness={0.3} emissive="#4c1d95" emissiveIntensity={0.4} />
        </RoundedBox>
        <RoundedBox args={[0.95, 1.25, 0.06]} radius={0.06} position={[1.95, -0.45, -0.25]} rotation={[0, -0.35, -0.06]}>
          <meshStandardMaterial color="#0f172a" metalness={0.4} roughness={0.3} emissive="#1d4ed8" emissiveIntensity={0.45} />
        </RoundedBox>
      </Float>

      {/* 3D Originality Shield */}
      <mesh ref={shieldRef} position={[1.45, 0.75, 0.55]}>
        <octahedronGeometry args={[0.42, 0]} />
        <meshStandardMaterial
          color="#38bdf8"
          metalness={0.75}
          roughness={0.18}
          emissive="#7c3aed"
          emissiveIntensity={0.55}
          wireframe={false}
        />
      </mesh>

      {/* Similarity verification orbital ring */}
      <mesh ref={ringRef} position={[0, 0, 0]}>
        <torusGeometry args={[1.85, 0.025, 16, 100]} />
        <meshStandardMaterial color="#818cf8" emissive="#6366f1" emissiveIntensity={0.9} />
      </mesh>

      {/* Subtle dynamic particle field */}
      <points>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particles, 3]} />
        </bufferGeometry>
        <pointsMaterial size={0.045} color="#93c5fd" transparent opacity={0.7} sizeAttenuation />
      </points>
    </group>
  );
}

export default function HeroDocumentScene() {
  return (
    <div className="w-full h-[380px] sm:h-[440px] rounded-3xl overflow-hidden border border-purple-500/25 bg-[#060919]/80 shadow-2xl">
      <Canvas camera={{ position: [0, 0.2, 5.4], fov: 45 }} dpr={[1, 1.75]}>
        <ambientLight intensity={0.65} />
        <directionalLight position={[4, 5, 4]} intensity={1.4} color="#a78bfa" />
        <pointLight position={[-4, -3, 3]} intensity={1.2} color="#38bdf8" />
        <DocumentCluster />
        <OrbitControls enableZoom={false} enablePan={false} autoRotate={false} />
      </Canvas>
    </div>
  );
}
