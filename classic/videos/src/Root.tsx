import React from "react";
import { Composition, Folder } from "remotion";
import { FPS, H, W } from "./theme";
import { Promo, promoTimeline } from "./videos/Promo";
import { HowItWorks, howItWorksTimeline } from "./videos/HowItWorks";
import { Architecture, architectureTimeline } from "./videos/Architecture";
import { Documents, documentsTimeline } from "./videos/Documents";
import { KnowledgeBase, knowledgeBaseTimeline } from "./videos/KnowledgeBase";
import { ArchDoc, archDocTimeline } from "./videos/ArchDoc";

export const RemotionRoot: React.FC = () => (
  <>
    <Folder name="promo">
      <Composition id="Promo" component={Promo} durationInFrames={promoTimeline.total} fps={FPS} width={W} height={H} />
    </Folder>
    <Folder name="explainers">
      <Composition id="A-HowItWorks" component={HowItWorks} durationInFrames={howItWorksTimeline.total} fps={FPS} width={W} height={H} />
      <Composition id="B-Architecture" component={Architecture} durationInFrames={architectureTimeline.total} fps={FPS} width={W} height={H} />
      <Composition id="C-Documents" component={Documents} durationInFrames={documentsTimeline.total} fps={FPS} width={W} height={H} />
      <Composition id="D-KnowledgeBase" component={KnowledgeBase} durationInFrames={knowledgeBaseTimeline.total} fps={FPS} width={W} height={H} />
      <Composition id="E-ArchitectureDoc" component={ArchDoc} durationInFrames={archDocTimeline.total} fps={FPS} width={W} height={H} />
    </Folder>
  </>
);
