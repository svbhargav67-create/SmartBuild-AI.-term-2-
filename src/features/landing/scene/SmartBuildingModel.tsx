import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { ARCHITECTURAL_CHAPTERS } from '@/features/landing/scene/sceneConfig';

export interface SmartBuildingModelProps {
  /** Normalized scroll progress from 0 to 1 across the architectural story */
  scrollProgressRef: React.MutableRefObject<number>;
  /** Active chapter index (-1 during hero idle mode) */
  activeChapter: number;
  /** Whether the scene is rendered in Hero mode (compact) or Story mode (exploded scroll) */
  mode: 'hero' | 'story';
}

interface FloorSpec {
  index: number;
  baseY: number;
  accent: string;
  slabColor: string;
  interiorType: 'lobby' | 'living' | 'maintenance' | 'finance' | 'community';
}

const FLOORS: FloorSpec[] = [
  { index: 0, baseY: -2.0, accent: '#F59E0B', slabColor: '#111827', interiorType: 'lobby' },
  { index: 1, baseY: -0.95, accent: '#38BDF8', slabColor: '#131C2E', interiorType: 'living' },
  { index: 2, baseY: 0.1, accent: '#FB923C', slabColor: '#131C2E', interiorType: 'maintenance' },
  { index: 3, baseY: 1.15, accent: '#34D399', slabColor: '#131C2E', interiorType: 'finance' },
  { index: 4, baseY: 2.2, accent: '#818CF8', slabColor: '#131C2E', interiorType: 'community' },
];

function FloorInterior({ type, accent, isHighlighted }: { type: FloorSpec['interiorType']; accent: string; isHighlighted: boolean }) {
  const glowIntensity = isHighlighted ? 1.85 : 0.45;

  if (type === 'lobby') {
    return (
      <group position={[0, 0.22, 0]}>
        {/* Reception desk */}
        <mesh position={[0, 0, 0.65]} castShadow>
          <boxGeometry args={[1.35, 0.28, 0.35]} />
          <meshStandardMaterial color="#1E293B" metalness={0.4} roughness={0.3} />
        </mesh>
        {/* Security gate portal */}
        <mesh position={[-1.05, 0.08, 0.9]}>
          <boxGeometry args={[0.12, 0.45, 0.5]} />
          <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={glowIntensity} />
        </mesh>
        <mesh position={[1.05, 0.08, 0.9]}>
          <boxGeometry args={[0.12, 0.45, 0.5]} />
          <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={glowIntensity} />
        </mesh>
        {/* Parcel lockers */}
        <mesh position={[1.15, 0.06, -0.75]}>
          <boxGeometry args={[0.7, 0.42, 0.45]} />
          <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.35} />
        </mesh>
      </group>
    );
  }

  if (type === 'living') {
    return (
      <group position={[0, 0.22, 0]}>
        {/* 4 partitioned residential/hostel units */}
        {[
          [-0.85, -0.65],
          [0.85, -0.65],
          [-0.85, 0.65],
          [0.85, 0.65],
        ].map(([x, z], idx) => (
          <group key={idx} position={[x, 0, z]}>
            <mesh castShadow>
              <boxGeometry args={[1.15, 0.32, 0.85]} />
              <meshStandardMaterial
                color="#1E293B"
                metalness={0.25}
                roughness={0.45}
                transparent
                opacity={0.85}
              />
            </mesh>
            {/* AI voice smart-hub pulse node inside each unit */}
            <mesh position={[0, 0.2, 0]}>
              <cylinderGeometry args={[0.09, 0.09, 0.06, 16]} />
              <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={glowIntensity} />
            </mesh>
          </group>
        ))}
      </group>
    );
  }

  if (type === 'maintenance') {
    return (
      <group position={[0, 0.22, 0]}>
        {/* MEP mechanical & plumbing utility manifolds */}
        <mesh position={[-0.95, 0.04, 0]}>
          <boxGeometry args={[0.85, 0.36, 1.8]} />
          <meshStandardMaterial color="#273449" metalness={0.65} roughness={0.25} />
        </mesh>
        {/* Conduit pipes */}
        {[-0.45, 0, 0.45].map((z, idx) => (
          <mesh key={idx} position={[0.7, 0.06, z]} rotation={[0, 0, Math.PI / 2]}>
            <cylinderGeometry args={[0.06, 0.06, 1.5, 12]} />
            <meshStandardMaterial
              color={accent}
              emissive={accent}
              emissiveIntensity={glowIntensity * 0.8}
              metalness={0.7}
              roughness={0.2}
            />
          </mesh>
        ))}
      </group>
    );
  }

  if (type === 'finance') {
    return (
      <group position={[0, 0.22, 0]}>
        {/* Two visually separated ledger wings: Resident Billing vs SaaS Subscription */}
        <mesh position={[-0.85, 0.05, 0]}>
          <boxGeometry args={[1.25, 0.34, 1.7]} />
          <meshStandardMaterial color="#0F2922" metalness={0.4} roughness={0.3} />
        </mesh>
        <mesh position={[0.85, 0.05, 0]}>
          <boxGeometry args={[1.25, 0.34, 1.7]} />
          <meshStandardMaterial color="#172554" metalness={0.4} roughness={0.3} />
        </mesh>
        {/* Separation divider bar */}
        <mesh position={[0, 0.14, 0]}>
          <boxGeometry args={[0.08, 0.42, 2.0]} />
          <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={glowIntensity} />
        </mesh>
      </group>
    );
  }

  // Community & terrace lounge
  return (
    <group position={[0, 0.22, 0]}>
      {/* Clubhouse pavilion */}
      <mesh position={[-0.55, 0.08, -0.35]}>
        <boxGeometry args={[1.6, 0.42, 1.25]} />
        <meshStandardMaterial color="#1E293B" metalness={0.35} roughness={0.25} />
      </mesh>
      {/* Green landscaped terrace planters */}
      <mesh position={[0.95, -0.02, 0.55]}>
        <boxGeometry args={[0.85, 0.18, 0.85]} />
        <meshStandardMaterial color="#065F46" roughness={0.8} />
      </mesh>
      <mesh position={[0.95, 0.14, -0.55]}>
        <boxGeometry args={[0.7, 0.26, 0.7]} />
        <meshStandardMaterial color={accent} emissive={accent} emissiveIntensity={glowIntensity * 0.7} />
      </mesh>
    </group>
  );
}

export function SmartBuildingModel({
  scrollProgressRef,
  activeChapter,
  mode,
}: SmartBuildingModelProps) {
  const towerGroupRef = useRef<THREE.Group>(null);
  const floorRefs = useRef<(THREE.Group | null)[]>([]);
  const roofRef = useRef<THREE.Group>(null);
  const elevatorRef = useRef<THREE.Mesh>(null);

  const currentCamPos = useRef(new THREE.Vector3(7.4, 4.4, 7.8));
  const currentCamTarget = useRef(new THREE.Vector3(0, 0.4, 0));

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const elapsed = state.clock.getElapsedTime();

    let targetExplosion = 0.08;
    let targetRotationY = elapsed * 0.14;
    let targetCam = new THREE.Vector3(7.4, 4.4, 7.8);
    let targetLook = new THREE.Vector3(0, 0.5, 0);

    if (mode === 'story') {
      const progress = THREE.MathUtils.clamp(scrollProgressRef.current, 0, 1);
      const chapterFloat = progress * (ARCHITECTURAL_CHAPTERS.length - 1);
      const lowerIdx = Math.floor(chapterFloat);
      const upperIdx = Math.min(lowerIdx + 1, ARCHITECTURAL_CHAPTERS.length - 1);
      const t = chapterFloat - lowerIdx;

      const cA = ARCHITECTURAL_CHAPTERS[lowerIdx];
      const cB = ARCHITECTURAL_CHAPTERS[upperIdx];

      targetExplosion = THREE.MathUtils.lerp(cA.explosionFactor, cB.explosionFactor, t);
      targetRotationY = THREE.MathUtils.lerp(cA.rotationY, cB.rotationY, t) + Math.sin(elapsed * 0.35) * 0.06;

      targetCam = new THREE.Vector3(
        THREE.MathUtils.lerp(cA.cameraPosition[0], cB.cameraPosition[0], t),
        THREE.MathUtils.lerp(cA.cameraPosition[1], cB.cameraPosition[1], t),
        THREE.MathUtils.lerp(cA.cameraPosition[2], cB.cameraPosition[2], t)
      );
      targetLook = new THREE.Vector3(
        THREE.MathUtils.lerp(cA.cameraTarget[0], cB.cameraTarget[0], t),
        THREE.MathUtils.lerp(cA.cameraTarget[1], cB.cameraTarget[1], t),
        THREE.MathUtils.lerp(cA.cameraTarget[2], cB.cameraTarget[2], t)
      );
    } else {
      // Hero subtle breathing float
      targetExplosion = 0.12 + Math.sin(elapsed * 0.8) * 0.04;
    }

    if (towerGroupRef.current) {
      towerGroupRef.current.rotation.y = THREE.MathUtils.lerp(
        towerGroupRef.current.rotation.y,
        targetRotationY,
        dt * 3.5
      );
    }

    // Smoothly expand floors vertically for interior reveal
    FLOORS.forEach((floor, idx) => {
      const group = floorRefs.current[idx];
      if (!group) return;
      const expandedOffset = idx * targetExplosion * 0.72;
      const highlightBoost = mode === 'story' && activeChapter === idx ? 0.12 : 0;
      const desiredY = floor.baseY + expandedOffset + highlightBoost;
      group.position.y = THREE.MathUtils.lerp(group.position.y, desiredY, dt * 4.5);
    });

    if (roofRef.current) {
      const roofY = 3.25 + FLOORS.length * targetExplosion * 0.72;
      roofRef.current.position.y = THREE.MathUtils.lerp(roofRef.current.position.y, roofY, dt * 4.5);
    }

    // Animate central elevator car smoothly up and down the glass shaft
    if (elevatorRef.current) {
      const maxTravel = 2.0 + targetExplosion * 1.4;
      elevatorRef.current.position.y = Math.sin(elapsed * 0.7) * maxTravel * 0.5 + 0.5;
    }

    // Damped camera movement
    currentCamPos.current.lerp(targetCam, dt * 3.2);
    currentCamTarget.current.lerp(targetLook, dt * 3.2);
    state.camera.position.copy(currentCamPos.current);
    state.camera.lookAt(currentCamTarget.current);
  });

  return (
    <group ref={towerGroupRef} position={[0, -0.35, 0]}>
      {/* Architectural Ground Plinth */}
      <mesh position={[0, -2.35, 0]} receiveShadow>
        <boxGeometry args={[6.4, 0.22, 6.4]} />
        <meshStandardMaterial color="#0A0F1D" metalness={0.5} roughness={0.35} />
      </mesh>
      <mesh position={[0, -2.23, 0]}>
        <boxGeometry args={[5.2, 0.03, 5.2]} />
        <meshStandardMaterial
          color="#38BDF8"
          emissive="#38BDF8"
          emissiveIntensity={0.45}
          transparent
          opacity={0.35}
        />
      </mesh>

      {/* Central Spine / Elevator Glass Core */}
      <mesh position={[0, 0.6, 0]}>
        <boxGeometry args={[0.52, 5.6, 0.52]} />
        <meshPhysicalMaterial
          color="#0EA5E9"
          transparent
          opacity={0.18}
          roughness={0.1}
          metalness={0.2}
        />
      </mesh>
      <mesh ref={elevatorRef} position={[0, 0, 0]}>
        <boxGeometry args={[0.36, 0.42, 0.36]} />
        <meshStandardMaterial color="#38BDF8" emissive="#38BDF8" emissiveIntensity={1.6} />
      </mesh>

      {/* 5 Independently Animated Architectural Floors */}
      {FLOORS.map((floor, idx) => {
        const isHighlighted = mode === 'story' ? activeChapter === idx : idx === 1;
        return (
          <group
            key={floor.index}
            ref={(el) => {
              floorRefs.current[idx] = el;
            }}
            position={[0, floor.baseY, 0]}
          >
            {/* Primary Floor Slab */}
            <mesh castShadow receiveShadow>
              <boxGeometry args={[3.8, 0.14, 3.2]} />
              <meshStandardMaterial
                color={floor.slabColor}
                metalness={0.55}
                roughness={0.3}
              />
            </mesh>

            {/* Glowing Architectural Perimeter Trim */}
            <mesh position={[0, -0.06, 0]}>
              <boxGeometry args={[3.86, 0.035, 3.26]} />
              <meshStandardMaterial
                color={floor.accent}
                emissive={floor.accent}
                emissiveIntensity={isHighlighted ? 2.1 : 0.4}
              />
            </mesh>

            {/* Corner Structural Columns */}
            {[
              [-1.78, -1.48],
              [1.78, -1.48],
              [-1.78, 1.48],
              [1.78, 1.48],
            ].map(([cx, cz], colIdx) => (
              <mesh key={colIdx} position={[cx, 0.42, cz]}>
                <boxGeometry args={[0.14, 0.72, 0.14]} />
                <meshStandardMaterial color="#334155" metalness={0.75} roughness={0.25} />
              </mesh>
            ))}

            {/* Curtain Wall Glass Facade (semi-transparent to reveal interior) */}
            <mesh position={[0, 0.42, 0]}>
              <boxGeometry args={[3.62, 0.68, 3.02]} />
              <meshPhysicalMaterial
                color={isHighlighted ? floor.accent : '#64748B'}
                transparent
                opacity={isHighlighted ? 0.14 : 0.1}
                roughness={0.08}
                metalness={0.15}
              />
            </mesh>

            {/* Floor-Specific Interior Architecture */}
            <FloorInterior
              type={floor.interiorType}
              accent={floor.accent}
              isHighlighted={isHighlighted}
            />
          </group>
        );
      })}

      {/* Rooftop Smart Building & IoT Readiness Deck */}
      <group ref={roofRef} position={[0, 3.25, 0]}>
        <mesh castShadow>
          <boxGeometry args={[3.9, 0.16, 3.3]} />
          <meshStandardMaterial color="#0F172A" metalness={0.6} roughness={0.3} />
        </mesh>
        {/* Solar Panel Array */}
        {[-1.0, 0, 1.0].map((x, idx) => (
          <mesh key={idx} position={[x, 0.22, -0.55]} rotation={[-0.25, 0, 0]}>
            <boxGeometry args={[0.8, 0.05, 0.95]} />
            <meshStandardMaterial color="#1D4ED8" metalness={0.8} roughness={0.18} />
          </mesh>
        ))}
        {/* Overhead Water Tank & Smart Sensor Beacon */}
        <mesh position={[-1.05, 0.36, 0.75]}>
          <cylinderGeometry args={[0.38, 0.38, 0.55, 20]} />
          <meshStandardMaterial color="#334155" metalness={0.5} roughness={0.35} />
        </mesh>
        {/* SmartBuild Telemetry Crown */}
        <mesh position={[1.05, 0.45, 0.75]}>
          <cylinderGeometry args={[0.06, 0.12, 0.75, 12]} />
          <meshStandardMaterial color="#38BDF8" emissive="#38BDF8" emissiveIntensity={1.6} />
        </mesh>
      </group>
    </group>
  );
}
