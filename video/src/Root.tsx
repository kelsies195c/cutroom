import React from 'react';
import {Composition} from 'remotion';
import {Story, FPS, W, H, Props} from './Story';

// The footage description comes from video/prep.py (public/props.json, passed with --props);
// the film's length is the sequence prep.py laid out.
export const Root: React.FC = () => (
	<Composition
		id="story"
		component={Story}
		durationInFrames={300}
		fps={FPS}
		width={W}
		height={H}
		defaultProps={{} as Props}
		calculateMetadata={({props}) => ({durationInFrames: Math.round(((props as Props).duration ?? 10) * FPS)})}
	/>
);
