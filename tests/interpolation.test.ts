import { expect, it } from "vitest";
import { Interpolator } from "../src/client/interpolation.ts";

const at = (x: number, aim = 0) => new Map([["a", { x, y: 0, aim }]]);

it("interpolates between snapshots 100 ms in the past", () => {
  const i = new Interpolator();
  i.push(0, at(0));
  i.push(50, at(10));
  expect(i.sample("a", 125)).toEqual({ x: 5, y: 0, aim: 0 });
  expect(i.sample("a", 500)).toEqual({ x: 10, y: 0, aim: 0 });
});

it("holds the old position across an idle gap instead of creeping", () => {
  const i = new Interpolator();
  i.push(0, at(0));
  i.push(5000, at(10));
  expect(i.sample("a", 5025)).toEqual({ x: 0, y: 0, aim: 0 });
});

it("snaps on round restart", () => {
  const i = new Interpolator();
  i.push(0, at(0));
  i.push(50, at(600));
  expect(i.sample("a", 110)).toEqual({ x: 600, y: 0, aim: 0 });
});

it("turns the aim the short way across the wrap point", () => {
  const i = new Interpolator();
  i.push(0, at(0, 3));
  i.push(50, at(0, -3));
  expect(Math.abs(i.sample("a", 125)!.aim)).toBeCloseTo(Math.PI);
});
