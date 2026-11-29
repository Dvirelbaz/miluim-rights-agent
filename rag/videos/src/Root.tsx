import React from "react";
import { Composition } from "remotion";
import { FPS, H, W } from "./theme";
import { Promo, promoTimeline } from "./videos/Promo";

export const RemotionRoot: React.FC = () => (
  <Composition id="Promo" component={Promo} durationInFrames={promoTimeline.total} fps={FPS} width={W} height={H} />
);
