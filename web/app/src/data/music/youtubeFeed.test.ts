import { describe, expect, it } from 'vitest';
import { YTNodes } from 'youtubei.js/web';
import { mapYouTubeVideoNode } from './api';

describe('mapYouTubeVideoNode', () => {
  it('maps LockupView nodes returned by YouTube HomeFeed', () => {
    const node = new YTNodes.LockupView({
      contentId: 'abc123XYZ00',
      contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
      metadata: {
        lockupMetadataViewModel: {
          title: { content: 'My Subscribed Channel Video' },
          metadata: {
            contentMetadataViewModel: {
              metadataRows: [
                { metadataParts: [{ text: { content: 'Tech Channel' } }] },
                {
                  metadataParts: [
                    { text: { content: '120K views' } },
                    { text: { content: '3 hours ago' } },
                  ],
                },
              ],
            },
          },
        },
      },
      contentImage: {
        thumbnailViewModel: {
          image: {
            sources: [
              { url: 'https://i.ytimg.com/vi/abc123XYZ00/hqdefault.jpg', width: 480, height: 360 },
              { url: 'https://i.ytimg.com/vi/abc123XYZ00/maxresdefault.jpg', width: 1280, height: 720 },
            ],
          },
          overlays: [
            {
              thumbnailOverlayBadgeViewModel: {
                thumbnailBadges: [
                  {
                    thumbnailBadgeViewModel: {
                      text: '12:34',
                      badgeStyle: 'THUMBNAIL_OVERLAY_BADGE_STYLE_DEFAULT',
                    },
                  },
                ],
                position: 'THUMBNAIL_OVERLAY_BADGE_POSITION_BOTTOM_END',
              },
            },
          ],
        },
      },
    } as never);

    const mapped = mapYouTubeVideoNode(node);
    expect(mapped).toEqual({
      kind: 'video',
      id: 'abc123XYZ00',
      title: 'My Subscribed Channel Video',
      subtitle: 'Tech Channel • 120K views • 3 hours ago',
      artists: [{ name: 'Tech Channel', id: null }],
      album: null,
      thumbnail: 'https://i.ytimg.com/vi/abc123XYZ00/maxresdefault.jpg',
      wide: true,
      durationSec: 754,
      explicit: false,
    });
  });

  it('maps ShortsLockupView nodes using on_tap_endpoint videoId', () => {
    const node = new YTNodes.ShortsLockupView({
      entityId: 'shorts-shelf-item-999',
      accessibilityText: 'Cool Short, 50K views - play Short',
      thumbnail: {
        sources: [{ url: 'https://i.ytimg.com/vi/shortVid999/oar2.jpg', width: 405, height: 720 }],
      },
      onTap: {
        innertubeCommand: {
          reelWatchEndpoint: {
            videoId: 'shortVid999',
          },
        },
      },
      menuOnTap: {},
      indexInCollection: 0,
      menuOnTapA11yLabel: 'More actions',
      overlayMetadata: {
        primaryText: { content: 'Cool Short' },
        secondaryText: { content: '50K views' },
      },
    } as never);

    const mapped = mapYouTubeVideoNode(node);
    expect(mapped).toEqual({
      kind: 'video',
      id: 'shortVid999',
      title: 'Cool Short',
      subtitle: '50K views',
      artists: [],
      album: null,
      thumbnail: 'https://i.ytimg.com/vi/shortVid999/oar2.jpg',
      wide: true,
      durationSec: null,
      explicit: false,
    });
  });
});
