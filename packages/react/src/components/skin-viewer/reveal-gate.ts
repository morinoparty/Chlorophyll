type RevealKey = "skin" | "right" | "left";

interface RevealGate {
    /** 待っているものの 1 つが終わった(成功・失敗どちらでも)ことを伝える */
    settle: (key: RevealKey) => void;
    /** 見せる前にアンマウントされたときなど、以後 reveal を呼ばないようにする */
    dispose: () => void;
}

// 最初にプレイヤーを見せるタイミングをそろえる。
// 待つものがすべて終わるか、上限時間を過ぎたときに reveal を 1 度だけ呼ぶ。
// 待つものが無ければ、その場で reveal する
const createRevealGate = (keys: readonly RevealKey[], timeoutMs: number, reveal: () => void): RevealGate => {
    const pending = new Set(keys);
    let finished = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = () => {
        if (finished) {
            return;
        }
        finished = true;
        clearTimeout(timer);
        reveal();
    };

    if (pending.size === 0) {
        finish();
    } else {
        // 読み込みが遅い・終わらない場合でも、いつまでも何も出ない状態にはしない
        timer = setTimeout(finish, timeoutMs);
    }

    return {
        settle: (key) => {
            pending.delete(key);
            if (pending.size === 0) {
                finish();
            }
        },
        dispose: () => {
            finished = true;
            clearTimeout(timer);
        },
    };
};

export type { RevealGate, RevealKey };
export { createRevealGate };
