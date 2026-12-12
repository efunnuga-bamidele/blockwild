import * as THREE from 'three';
import type { InputState } from '../engine/input';
import { moveBody, type Body, type SolidTest } from './physics';

export const PLAYER_WIDTH = 0.6;
export const PLAYER_HEIGHT = 1.8;
const EYE_HEIGHT = 1.62;
const SNEAK_EYE_HEIGHT = 1.45;

const GRAVITY = 28;
const TERMINAL_VELOCITY = 60;
const JUMP_VELOCITY = 8.6; // ≈ 1.3 blocks high
const WALK_SPEED = 4.3;
const SPRINT_SPEED = 5.8;
const SNEAK_SPEED = 1.4;
const FLY_SPEED = 11;
const FLY_SPRINT_SPEED = 24;
const FLY_VERTICAL_SPEED = 8;
const SWIM_FACTOR = 0.5;

const SENSITIVITY = 0.0022;
const PHYSICS_STEP = 1 / 120;

export interface Surroundings {
  isSolid: SolidTest;
  isWater: (x: number, y: number, z: number) => boolean;
}

/** Things the player does that make a sound. */
export interface PlayerEvents {
  step(sprinting: boolean): void;
  land(fallSpeed: number): void;
  splash(speed: number): void;
  swimStroke(): void;
}

/** The player: look direction, movement modes (walk, swim, fly) and the camera that follows them. */
export class Player {
  events: PlayerEvents = { step() {}, land() {}, splash() {}, swimStroke() {} };
  private swimTimer = 0;
  readonly body: Body = {
    pos: { x: 0, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    width: PLAYER_WIDTH,
    height: PLAYER_HEIGHT,
    onGround: false,
  };
  yaw = 0;
  pitch = -0.2;
  flying = false;
  inWater = false;
  private eyeHeight = EYE_HEIGHT;
  private bobPhase = 0;
  private bobAmount = 0;
  sprinting = false;
  /** Mouse sensitivity multiplier and field of view, from the settings. */
  sensitivity = 1;
  baseFov = 72;
  /** 0..1: a quick sideways tilt of the view when hurt, fading out. */
  hurtShake = 0;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  setPosition(x: number, y: number, z: number) {
    this.body.pos = { x, y, z };
    this.body.vel = { x: 0, y: 0, z: 0 };
  }

  look(dx: number, dy: number) {
    const k = SENSITIVITY * this.sensitivity;
    this.yaw -= dx * k;
    this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch - dy * k));
  }

  toggleFlying() {
    this.flying = !this.flying;
    if (this.flying) this.body.vel.y = 0;
  }

  /** Where the eye is, in world space. */
  eye(): THREE.Vector3 {
    return new THREE.Vector3(this.body.pos.x, this.body.pos.y + this.eyeHeight, this.body.pos.z);
  }

  update(dt: number, input: InputState, world: Surroundings) {
    let remaining = dt;
    while (remaining > 1e-6) {
      const step = Math.min(PHYSICS_STEP, remaining);
      this.step(step, input, world);
      remaining -= step;
    }
    this.updateCamera(dt, input);
  }

  private step(dt: number, input: InputState, world: Surroundings) {
    const b = this.body;
    const p = b.pos;
    const wasInWater = this.inWater;
    this.inWater = world.isWater(Math.floor(p.x), Math.floor(p.y + 0.4), Math.floor(p.z));
    if (this.inWater && !wasInWater && b.vel.y < -3) this.events.splash(-b.vel.y);
    this.sprinting = input.sprint && input.forward > 0 && !input.sneak;

    // Wanted horizontal direction from the keys and where we're looking. Forward is -Z at yaw 0.
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = -sin * input.forward + cos * input.strafe;
    let wz = -cos * input.forward - sin * input.strafe;
    const len = Math.hypot(wx, wz);
    if (len > 1) { wx /= len; wz /= len; }

    let speed: number;
    let accel: number;
    if (this.flying) {
      speed = this.sprinting ? FLY_SPRINT_SPEED : FLY_SPEED;
      accel = 10;
      const vy = (input.jump ? 1 : 0) - (input.sneak ? 1 : 0);
      b.vel.y += (vy * FLY_VERTICAL_SPEED - b.vel.y) * (1 - Math.exp(-accel * dt));
    } else {
      speed = input.sneak ? SNEAK_SPEED : this.sprinting ? SPRINT_SPEED : WALK_SPEED;
      accel = b.onGround ? 14 : 3;
      if (this.inWater) {
        speed *= SWIM_FACTOR;
        accel = 6;
        b.vel.y -= GRAVITY * 0.25 * dt;
        b.vel.y *= Math.exp(-2.5 * dt);
        if (input.jump) b.vel.y = Math.min(b.vel.y + 22 * dt, 3.2);
      } else {
        b.vel.y = Math.max(-TERMINAL_VELOCITY, b.vel.y - GRAVITY * dt);
        if (input.jump && b.onGround) {
          b.vel.y = JUMP_VELOCITY;
          b.onGround = false;
        }
      }
    }

    const blend = 1 - Math.exp(-accel * dt);
    b.vel.x += (wx * speed - b.vel.x) * blend;
    b.vel.z += (wz * speed - b.vel.z) * blend;

    const wasOnGround = b.onGround, fallSpeed = -b.vel.y;
    moveBody(b, dt, world.isSolid, input.sneak && !this.flying);
    if (b.onGround && !wasOnGround && fallSpeed > 5 && !this.inWater) this.events.land(fallSpeed);
    if (this.inWater && !this.flying && (Math.abs(input.forward) + Math.abs(input.strafe) > 0 || input.jump)) {
      this.swimTimer -= dt;
      if (this.swimTimer <= 0) { this.events.swimStroke(); this.swimTimer = 0.7; }
    }
    // Touching the ground while flying lands you.
    if (this.flying && b.onGround) this.flying = false;
  }

  private updateCamera(dt: number, input: InputState) {
    const b = this.body;
    const targetEye = input.sneak && !this.flying ? SNEAK_EYE_HEIGHT : EYE_HEIGHT;
    this.eyeHeight += (targetEye - this.eyeHeight) * (1 - Math.exp(-14 * dt));

    // Gentle head bob while walking on the ground.
    const horizontalSpeed = Math.hypot(b.vel.x, b.vel.z);
    const walking = b.onGround && !this.flying && horizontalSpeed > 0.5;
    this.bobAmount += ((walking ? 1 : 0) - this.bobAmount) * (1 - Math.exp(-8 * dt));
    if (walking) {
      // One footstep each half bob cycle.
      const before = Math.floor(this.bobPhase / Math.PI);
      this.bobPhase += horizontalSpeed * dt * 1.9;
      if (Math.floor(this.bobPhase / Math.PI) !== before && !this.inWater) this.events.step(this.sprinting);
    }
    const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.06 * this.bobAmount;
    const bobSide = Math.cos(this.bobPhase) * 0.03 * this.bobAmount;

    const cos = Math.cos(this.yaw), sin = Math.sin(this.yaw);
    this.camera.position.set(b.pos.x + cos * bobSide, b.pos.y + this.eyeHeight + bobY, b.pos.z - sin * bobSide);
    this.hurtShake = Math.max(0, this.hurtShake - dt * 3);
    this.euler.set(this.pitch, this.yaw, Math.sin(this.hurtShake * Math.PI) * 0.12 * this.hurtShake);
    this.camera.quaternion.setFromEuler(this.euler);

    const fovTarget = this.baseFov + (this.sprinting ? (this.flying ? 14 : 8) : 0);
    this.camera.fov += (fovTarget - this.camera.fov) * (1 - Math.exp(-8 * dt));
    this.camera.updateProjectionMatrix();
  }
}
