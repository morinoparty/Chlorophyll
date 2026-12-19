// 非同期に描画するコンポーネント(MinecraftItem / SkinViewer)が、描画し終えたかを外から確かめるための内部モジュール。
// VRT (storybook/.storybook/vrt/setup.ts) が「全部描き終わってから撮る」ために読む。パッケージの公開 API には含めない。
//
// 読み込み中の MinecraftItem は DOM に何も出さないため、DOM を見るだけでは「まだ描いていない」と「何も無い」を区別できない。
// そこで、描画を始めた側がここに登録し、実際に 1 フレーム描いた後で取り下げる

interface RenderTask {
    /** タイムアウトなどのメッセージで、何が終わっていないかを示す名前 */
    label: string;
    /** 描画できずに終わった理由。描画を待っている間は undefined */
    failure?: string;
}

interface RenderHandle {
    /** 描画し終えたことを伝える。canvas に描いた場合は、その canvas も渡す */
    done: (canvas?: HTMLCanvasElement) => void;
    /** 読み込みの失敗などで、描画できないまま終わったことを伝える */
    fail: (reason: string) => void;
    /** アンマウントや描き直しのときに、登録を取り下げる */
    dispose: () => void;
}

const tasks = new Set<RenderTask>();
const drawnCanvases = new WeakSet<HTMLCanvasElement>();

/** 描画を始めたことを登録する。返り値の dispose は、effect の後片付けで必ず呼ぶ */
const startRender = (label: string): RenderHandle => {
    const task: RenderTask = { label };
    tasks.add(task);
    return {
        done: (canvas) => {
            tasks.delete(task);
            if (canvas) {
                drawnCanvases.add(canvas);
            }
        },
        fail: (reason) => {
            task.failure = reason;
        },
        dispose: () => {
            tasks.delete(task);
        },
    };
};

/** まだ描画し終えていないものの名前 */
const getPendingRenders = (): string[] =>
    [...tasks].filter((task) => task.failure === undefined).map((task) => task.label);

/** 描画できずに終わったものの名前と理由 */
const getFailedRenders = (): string[] =>
    [...tasks].filter((task) => task.failure !== undefined).map((task) => `${task.label}: ${task.failure}`);

/** canvas に 1 回でも描画し終えたか */
const isCanvasDrawn = (canvas: HTMLCanvasElement): boolean => drawnCanvases.has(canvas);

export type { RenderHandle };
export { getFailedRenders, getPendingRenders, isCanvasDrawn, startRender };
