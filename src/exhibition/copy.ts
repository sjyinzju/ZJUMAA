export type XYZ = [number, number, number]
type Exhibit = {
  file: string
  name: string
  text: string
  kind: 'object' | 'painting'
  support: 'plinth' | 'pins' | 'wedge' | 'scroll'
  span: number // longest object dimension, or mounted scroll height, in metres
  stopAt?: number // first close-up angle on direct navigation, as a fraction of the stop
  focusScale?: number // relative to the shared close-up framing
  focusLift?: number // fraction of the viewport height
  base: XYZ
  place: [number, number] // x, z on the first-floor plan
  eye: XYZ
  sweep?: [dx: number, dz: number, lead: number] // incoming camera offset and look-ahead
}

export type Hall = 1 | 4

const vessels: Exhibit[] = [
  {
    file: 'goose', name: '战国雁形尊', kind: 'object', support: 'plinth',
    span: 0.43, focusLift: 0.04, base: [0.75, 1.00, 0.65], place: [-12, -26.35], eye: [-10.75, 1.5, -23.55],
    text: '一只雁低首而立，扁喙前探，双足托起浑圆的器腹。匠人把盛酒的器身藏进鸟的轮廓，双翼顺着背盖向尾端收拢。沿盖缘细看，羽纹、环钮与合缝各有位置，鸟的形态和器的用途在此相合。',
  },
  {
    file: 'sword', name: '吴王夫差剑', kind: 'object', support: 'pins',
    span: 0.72, base: [1.1, 0.85, 0.55], place: [-17.7, -26.35], eye: [-16.55, 1.55, -23.38],
    text: '这柄春秋铜剑以铭文留下吴王夫差之名。剑身中央一道脊线贯向锋端，两侧刃面在光下明暗相分。视线向下，窄格与双箍相接，柄末收作圆首。铜绿和赭色斑驳相间，局部仍可辨见古文字的笔画。',
  },
  {
    file: 'jue', name: '兽面纹爵', kind: 'object', support: 'plinth',
    span: 0.24, stopAt: 0.275, focusScale: 0.89, base: [0.68, 0.98, 0.59], place: [-23.4, -26.35], eye: [-22.2, 1.52, -23.6],
    text: '从侧面看，长流与尖尾在器口两端伸展，两柱立在口沿之上。视线往下，器身收成三足，侧面伸出弧形的鋬。腹部的纹带随器身转折，兽面的双眼在青铜深浅交错的表面浮现。',
  },
  {
    file: 'jia', name: '兽面纹斝', kind: 'object', support: 'plinth',
    span: 0.36, stopAt: 0.355, focusScale: 0.895, base: [0.72, 0.98, 0.63], place: [-29.1, -26.35], eye: [-27.94, 1.52, -23.42],
    text: '斝（jiǎ）是古代的酒器。两柱从口沿高高伸出，柱帽上的旋纹由里向外铺开。转到正面，腹部凸起的兽眼隔着扉棱相望。再看器腹下方，三处鼓起的袋腹顺势收为三足，侧面的鋬与器身围出一道弧。',
  },
  {
    file: 'chunyu', name: '虎钮錞于', kind: 'object', support: 'plinth',
    span: 0.46, base: [0.75, 0.8, 0.65], place: [-34.8, -26.35], eye: [-33.55, 1.56, -23.6],
    text: '这件青铜乐器最生动的地方在器顶。一只小虎立在浅盘中央，昂首，弓起的尾巴在尾端回卷。绕到侧面，虎腹下的空隙透出光。盘沿之下是饱满的肩，器身向下渐渐收窄。',
  },
  {
    file: 'ge', name: '青铜戈', kind: 'object', support: 'pins',
    span: 0.45, base: [0.85, 0.92, 0.54], place: [-40.5, -26.35], eye: [-39.3, 1.51, -23.49],
    text: '戈的形体横向舒展，一端弯曲，另一端平直。平展的铜面上，颜色从深褐渐渐转为青绿。沿着边缘缓缓转动视角，凹处的锈色、细小的缺口和器身上透光的孔便依次显现。',
  },
  {
    file: 'yongzhong', name: '东周青铜甬钟', kind: 'object', support: 'plinth',
    span: 0.61, base: [0.78, 0.84, 0.64], place: [-47, -20.1], eye: [-43.85, 1.56, -21.2],
    sweep: [1.3, 1.85, 0.29],
    text: '以大都会艺术博物馆藏器为参照。钟顶伸出的长柄称为甬，八道棱线从柄端延伸至凸起的环带。钟身两面各有十八枚突起，成排分布在中央的长方形两侧。转至侧面，能看见钟口两角下垂，中间向上弯成弧线。',
  },
  {
    file: 'stele', name: '颜真卿西亭记碑', kind: 'object', support: 'wedge',
    span: 1.33, focusScale: 0.89, base: [1.55, 0.35, 0.85], place: [-45, -11.42], eye: [-42.85, 1.62, -14.65],
    sweep: [1.7, -0.75, 0.18],
    text: '唐大历十二年，颜真卿任湖州刺史，为修葺西亭撰文书碑。石灰岩从中部斜断，留下高低不齐的断口。碑面字迹历经磨蚀，转至碑阴，还能寻到篆书题名与楷书正文，沿石而读，可见一碑数面的书写。',
  },
]

const paintings: Exhibit[] = [
  {
    file: 'chunxuan', name: '沈周《椿萱图》', kind: 'painting', support: 'scroll',
    span: 1.84, base: [1.18, 0.34, 0.56], place: [10, -47.75], eye: [9.52, 1.55, -43.95],
    text: '安徽博物院藏。椿树与萱草，在古人的诗画里常寄托对父母的思念。沈周把高树和低处的草木收入同一立轴。沿画幅由上而下近看，树枝的转折与草叶的舒展，各有用笔的节奏。',
  },
  {
    file: 'lushan', name: '沈周《庐山高图》', kind: 'painting', support: 'scroll',
    span: 1.94, base: [1.24, 0.34, 0.56], place: [14, -47.75], eye: [13.52, 1.55, -43.95],
    text: '台北故宫博物院藏。沈周为老师陈宽祝寿，以庐山的高峻比喻师德。山巅的长题向下接着层叠的岩壁，瀑布从石隙间折落。顺着水声往下找，桥畔仰望飞泉的人，在苍松巨壑间只占寥寥几笔。',
  },
  {
    file: 'wanhe', name: '文徵明《万壑争流图》', kind: 'painting', support: 'scroll',
    span: 1.94, base: [1.05, 0.34, 0.56], place: [19.5, -47.75], eye: [19.02, 1.55, -43.95],
    text: '南京博物院藏。这轴山水把层层山势收入狭长的画幅。循着山谷向下看，两侧坡岸时而靠拢，时而让开一线水路。细笔积成的山石与树丛之间，留白把远近相隔的景物连在一起。',
  },
  {
    file: 'hanquan', name: '文徵明《古木寒泉图》', kind: 'painting', support: 'scroll',
    span: 1.96, base: [1.12, 0.34, 0.56], place: [23.5, -47.75], eye: [23.02, 1.55, -43.95],
    text: '台北故宫博物院藏。两株老树从近处拔起，枝干一曲一伸，几乎撑满画幅。沿树梢向右看，一道白泉穿过山石，笔墨最密的地方忽然透出亮光。树皮的皴擦与水流的留白，写出两种截然不同的质感。',
  },
  {
    file: 'liduanduan', name: '唐寅《李端端图》', kind: 'painting', support: 'scroll',
    span: 1.8, base: [1.27, 0.34, 0.56], place: [29, -47.75], eye: [28.52, 1.55, -43.95],
    text: '南京博物院藏，亦称《李端端落籍图》。唐寅把李端端的故事画成一场相见。人物的朝向、目光和手势，牵引着观者的视线。拉近画面，先看人物之间留出的距离，再看衣褶的长线和周围景物的细笔，便能读出画中的停顿。',
  },
  {
    file: 'songsheng', name: '唐寅《山路松声图》', kind: 'painting', support: 'scroll',
    span: 1.94, base: [1.27, 0.34, 0.56], place: [33, -47.75], eye: [32.52, 1.55, -43.95],
    text: '台北故宫博物院藏。主峰陡然立起，山路在松根与溪石之间转折。近处衣带轻扬的行人和小小的随从，为高山标出尺度。顺着松枝斜出的方向，视线越过溪桥，仿佛能听见风过林梢。',
  },
  {
    file: 'jiange', name: '仇英《剑阁图》', kind: 'painting', support: 'scroll',
    span: 1.9, base: [1.18, 0.34, 0.56], place: [38.5, -47.75], eye: [38.02, 1.55, -43.95],
    text: '上海博物馆藏。山势几乎占满了立轴，行旅的路在峭壁之间时隐时现。顺着画幅从高处向下寻，远峰、山径和人物逐层展开。崖壁上细密的线条与路上微小的人影，让人感到剑阁山路的险峻。',
  },
  {
    file: 'xiange', name: '仇英《仙山楼阁图》', kind: 'painting', support: 'scroll',
    span: 1.92, base: [1.23, 0.34, 0.56], place: [42.5, -47.75], eye: [42.02, 1.55, -43.95],
    text: '台北故宫博物院藏。青绿山峰隔着云气层层升起。先看山脚的门楼，再循树石间露出的屋檐往上走，纤细的界线勾出一座座楼阁。山岩的浓重设色与云雾的轻淡相接，让人间建筑有了仙境的距离。',
  },
]

export const halls = [
  { id: 1, label: '展厅一', title: '制器尚象', works: vessels },
  { id: 4, label: '展厅四', title: '吴门四家', works: paintings },
] as const
