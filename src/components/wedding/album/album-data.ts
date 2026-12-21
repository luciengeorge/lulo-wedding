export type Photo = {
  id: number;
  alt: string;
  position?: string;
};

// Distances are percentages of the collage width. The final value is in degrees.
type Frame = [left: number, top: number, width: number, height: number, rotation: number];
type AlbumItem = (Photo | { film: Photo[] }) & { frame: Frame; wide: Frame };

export const collage: AlbumItem[] = [
  {
    id: 19,
    alt: "Laura and Lucien kissing a tiny photograph",
    frame: [3.5, 5, 47, 32.9, -5],
    wide: [4.6, 5.4, 26.8, 19.1, -6],
  },
  {
    id: 20,
    alt: "Dressed in white by the garden cottage",
    frame: [54.4, 5.9, 41.4, 29.1, 4],
    wide: [33.5, 2.2, 22.9, 16.3, 3],
  },
  { id: 39, alt: "A close-up of the three of us", frame: [5.4, 39, 23.5, 31, 3], wide: [55.4, 7.5, 16.3, 21, -5] },
  {
    id: 10,
    alt: "Friends gathered in the garden",
    frame: [30.6, 36, 45.1, 30.1, -3],
    wide: [70.6, 4.4, 24.9, 17.2, 5],
  },
  { id: 25, alt: "A kiss beneath the palms", frame: [76.3, 35.3, 21.6, 40.4, 4], wide: [6.3, 26.6, 14.3, 26.8, 4] },
  {
    id: 5,
    alt: "A kiss on the beachfront in Rio",
    frame: [2.5, 71.2, 28.2, 37.6, -3],
    wide: [20.4, 23.6, 18.2, 23.9, -4],
  },
  { id: 30, alt: "Showing off our caricatures", frame: [33, 67, 32, 32.9, 5], wide: [38, 19, 17, 18, 6] },
  {
    id: 14,
    alt: "Cuddles with the dog by the rocks",
    frame: [70.2, 76.3, 25.4, 39.5, -5],
    wide: [79, 23.5, 16, 24, -5],
  },
  {
    id: 13,
    alt: "All three of us on the sofa",
    position: "50% 85%",
    frame: [27, 100.8, 37.6, 24.4, -3],
    wide: [54.5, 28.5, 24, 16, 3],
  },
  {
    id: 45,
    alt: "Laura twirling her red dress beside Lucien",
    frame: [2.2, 110.3, 23.5, 40.4, 5],
    wide: [2.4, 55.6, 15.3, 25.8, -4],
  },
  {
    id: 57,
    alt: "A street portrait in London",
    frame: [68.3, 116.1, 29.1, 34.8, 3],
    wide: [17.5, 49.5, 20.1, 22.9, 4],
  },
  { id: 46, alt: "Dinner under the lights", frame: [27.2, 125.9, 40.4, 28.2, 2], wide: [35.5, 39.4, 21, 15.3, -3] },
  {
    id: 6,
    alt: "Coffee for two on a city walk",
    frame: [4.6, 152.3, 29.1, 42.3, -5],
    wide: [55.4, 46.5, 15.3, 22.9, 4],
  },
  {
    id: 33,
    alt: "By the water with a four-legged friend",
    position: "50% 80%",
    frame: [36, 155.2, 29.1, 36.7, 4],
    wide: [70.5, 49, 15.5, 20, -4],
  },
  {
    id: 54,
    alt: "A selfie on the way to a black-tie evening",
    frame: [67.2, 151.5, 27.3, 47, -2],
    wide: [84, 56, 14, 24, 5],
  },
  {
    id: 55,
    alt: "Posing with a guard at the gate",
    frame: [2.3, 196.4, 24.4, 44.2, 4],
    wide: [6.4, 81.6, 15.3, 27.7, 4],
  },
  {
    id: 51,
    alt: "Laura signing the register with Lucien beside her",
    position: "50% 0%",
    frame: [29.3, 192.9, 40.4, 27.3, -3],
    wide: [21.6, 74.4, 23.9, 16.3, -4],
  },
  { id: 58, alt: "Match day in the stands", frame: [71.3, 199.4, 26.3, 45.1, 3], wide: [39.3, 56.6, 14.3, 24.9, 4] },
  { id: 26, alt: "A selfie on the road", frame: [28.4, 220.8, 43.2, 25.4, 4], wide: [53.7, 70.4, 28.7, 17.2, -4] },
  {
    id: 24,
    alt: "A bike ride through the countryside",
    position: "15% 50%",
    frame: [3.4, 242.4, 26.3, 44.2, -4],
    wide: [80.5, 85, 16, 28, 5],
  },
  {
    id: 59,
    alt: "Sun hats and sunglasses for two",
    frame: [32.9, 247.1, 31, 35.7, 3],
    wide: [21.4, 92.5, 17.2, 20.1, 5],
  },
  {
    id: 35,
    alt: "Sitting together on the bow of a boat",
    frame: [66.2, 245.6, 28.2, 49.8, -4],
    wide: [43.4, 86.7, 16.3, 28.7, -5],
  },
  { id: 50, alt: "Smiling together in the sunshine", frame: [3.2, 286.9, 40.4, 28.2, 3], wide: [58.5, 89, 20, 15, 4] },
  {
    id: 37,
    alt: "On the water with the hills behind us",
    frame: [45.7, 285, 34.8, 31, -4],
    wide: [3.5, 111.5, 22.9, 20.1, -5],
  },
  {
    id: 43,
    alt: "An elevator mirror selfie in evening wear",
    frame: [78.3, 297.2, 20.7, 36.7, 4],
    wide: [26, 113, 15, 26, 4],
  },
  {
    id: 31,
    alt: "An evening walk in the garden",
    frame: [4.6, 316.3, 29.1, 40.4, -3],
    wide: [63.4, 105.5, 16.3, 23.9, -4],
  },
  {
    id: 9,
    alt: "Together beside a turquoise pool in the forest",
    position: "65% 50%",
    frame: [35.5, 315.9, 40.4, 28.2, 4],
    wide: [41, 115, 24, 17, 3],
  },
  {
    id: 29,
    alt: "A hug and a bouquet at a café",
    frame: [73.3, 334.3, 24.4, 39.5, -4],
    wide: [79.4, 115.6, 16.3, 25.8, 5],
  },
  {
    id: 42,
    alt: "Pointing out the volcanic peaks",
    frame: [30.4, 345.8, 41.4, 26.3, -2],
    wide: [5.6, 133.4, 24.9, 16.3, 3],
  },
  {
    id: 40,
    alt: "A hike across volcanic rock",
    frame: [3.4, 358.4, 25.4, 44.2, 4],
    wide: [31.4, 141.6, 15.3, 25.8, -5],
  },
  {
    id: 11,
    alt: "Laura and Lucien overlooking the skyline",
    position: "50% 62%",
    frame: [29.7, 373.1, 29.1, 32.9, 4],
    wide: [47.4, 135.5, 19.1, 22, 4],
  },
  {
    id: 53,
    alt: "A snowy embrace in the mountains",
    frame: [65.1, 375.5, 27.3, 47.9, 4],
    wide: [67.3, 131.6, 14.3, 25.8, -5],
  },
  {
    id: 47,
    alt: "The puppy joining us at the counter",
    frame: [3.1, 403.9, 38.5, 28.2, -3],
    wide: [73.5, 157.4, 22.9, 16.3, 4],
  },
  {
    id: 52,
    alt: "Two pairs of ski goggles on the slopes",
    frame: [43, 406, 24.4, 32, -5],
    wide: [9.4, 151.5, 17.2, 22.9, -4],
  },
  { id: 38, alt: "A city stroll with the puppy", frame: [70.2, 425.2, 26.3, 36.7, 3], wide: [49, 159, 18, 25, 6] },
  {
    id: 8,
    alt: "A kiss in a sunlit courtyard",
    frame: [5.4, 433.2, 24.4, 38.5, 4],
    wide: [27.4, 170.6, 15.3, 24.9, 3],
  },
  {
    id: 56,
    alt: "Sharing a laugh over drinks in the garden",
    position: "50% 34%",
    frame: [33, 439.3, 32, 41.4, -4],
    wide: [4.5, 175.6, 20.1, 25.8, 4],
  },
  {
    id: 22,
    alt: "Together beside an open field",
    position: "50% 65%",
    frame: [67.2, 463.2, 27.3, 38.5, 4],
    wide: [76.4, 176.6, 18.2, 25.8, -5],
  },
  {
    id: 32,
    alt: "Lucien carrying Laura in a green dress",
    frame: [3.5, 474.2, 46.1, 38.5, -3],
    wide: [42, 185, 28, 23, -4],
  },
  { id: 3, alt: "Celebrating with a birthday cake", frame: [51.4, 482.1, 24.4, 33.8, 4], wide: [23, 198, 16, 22, 5] },
  { id: 4, alt: "A night out in matching jackets", frame: [74.3, 503.3, 23.5, 40.4, 4], wide: [69, 199, 15, 25, 4] },
  {
    film: [
      { id: 1, alt: "Laura and Lucien together at a party" },
      { id: 2, alt: "An arm around Laura, in black and white" },
      { id: 48, alt: "A spin on the dance floor", position: "50% 25%" },
    ],
    frame: [5.4, 516.6, 61.1, 18.8, -2],
    wide: [34.8, 210.3, 35.4, 11, -4],
  },
  {
    id: 36,
    alt: "Dressed up under a pink sky",
    frame: [2.5, 537.3, 28.2, 39.5, -5],
    wide: [3.4, 203.6, 18.2, 25.8, -4],
  },
  {
    id: 28,
    alt: "With the pup under the sparkling Eiffel Tower",
    frame: [33, 537.4, 32, 42.3, 2],
    wide: [19, 222, 19, 28, 3],
  },
  {
    id: 7,
    alt: "Laura and Lucien in the lights of Times Square",
    position: "50% 74%",
    frame: [67.2, 545.3, 28.2, 40.4, 5],
    wide: [81.4, 208.6, 15.3, 26.8, -5],
  },
  { id: 27, alt: "A night by the bonfire", frame: [14.2, 579.2, 32, 36.7, 4], wide: [6.4, 231.5, 16.3, 20.1, 5] },
  {
    id: 49,
    alt: "A kiss under the disco ball",
    frame: [50.7, 582.2, 32, 37.6, -4],
    wide: [72.4, 232.5, 17.2, 22.9, -6],
  },
  {
    id: 44,
    alt: "Lucien down on one knee on a hilltop",
    frame: [15.2, 621.7, 69.6, 53.6, -2],
    wide: [36, 225, 38, 31, -2],
  },
];
export const photos = collage.flatMap<Photo>((item) => ("film" in item ? item.film : [item]));
export function collageHeight(layout: "frame" | "wide") {
  return (
    Math.max(
      ...collage.map((item) => {
        const [, top, , height] = item[layout];
        return top + height;
      }),
    ) + 3
  );
}
