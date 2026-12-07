import React, { useEffect, useRef } from "react";
import type { OverviewCardId, OverviewMicroVisualMode } from "@/types/cfsm";
import { getLossTier } from "@/utils/carrierLoss";
import { CURRENCY_SYMBOLS, type CostTargetCurrency } from "@/utils/cost";

export interface StatMicroVisualProps {
  metric: OverviewCardId;
  ramPct?: number;
  diskPct?: number;
  avgCpu?: number;
  totalTcpConn?: number;
  totalUdpConn?: number;
  onlinePct?: number;
  onlineNodes?: number;
  offlineNodes?: number;
  totalNodes?: number;
  swapPct?: number;
  totalCores?: number;
  totalProcesses?: number;
  netUp?: number;
  netDown?: number;
  recentRebootSeconds?: number;
  costSummary?: { remainingCny: number; totalOriginalPriceCny?: number } | null;
  costCurrency?: CostTargetCurrency;
  microVisualMode?: OverviewMicroVisualMode;
  ctLoss?: number | null;
  cuLoss?: number | null;
  cmLoss?: number | null;
  peakLoss?: number | null;
}

export const StatMicroVisual: React.FC<StatMicroVisualProps> = ({
  metric,
  ramPct = 46.5,
  diskPct = 29.2,
  avgCpu = 31.7,
  totalTcpConn = 1250,
  totalUdpConn = 90,
  onlinePct = 100,
  onlineNodes = 6,
  offlineNodes = 0,
  totalNodes = 6,
  swapPct = 20,
  netUp = 0,
  netDown = 0,
  recentRebootSeconds = 86400 * 9,
  costSummary,
  costCurrency = "CNY",
  microVisualMode = "dynamic",
  ctLoss,
  cuLoss,
  cmLoss,
  peakLoss: _peakLoss,
}) => {
  const isStatic = microVisualMode === "static";
  switch (metric) {
    /* ------------------------------------------------------------------ *
     * 1. 内存用量 (RAM) / 虚拟内存 (Swap) - 超采样 240° 仪表盘 + 原生 DOM 高清字符
     * ------------------------------------------------------------------ */
    case "ram":
    case "swap": {
      const pct = Math.min(100, Math.max(0, metric === "swap" ? swapPct : ramPct));
      const radius = 41;
      const arcAngle = 270;
      const circumference = 2 * Math.PI * radius; // ~257.61
      const totalArcLength = circumference * (arcAngle / 360); // ~193.21
      const dashOffset = totalArcLength * (1 - pct / 100);
      const isHigh = pct >= 85;

      return (
        <div className="mao-micro-stage">
          <svg
            viewBox="0 0 100 100"
            className="mao-micro-svg mao-micro-gauge"
            aria-hidden="true"
          >
            {/* 背景暗轨 */}
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="9.6"
              strokeLinecap="round"
              strokeDasharray={`${totalArcLength} ${circumference}`}
              transform="rotate(135 50 50)"
              className="mao-gauge-track"
            />
            {/* 实时高能发光弧段 */}
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke={isHigh ? "var(--status-error, #ef4444)" : "currentColor"}
              strokeWidth="9.6"
              strokeLinecap="round"
              strokeDasharray={`${totalArcLength} ${circumference}`}
              strokeDashoffset={dashOffset}
              transform="rotate(135 50 50)"
              className="mao-gauge-fill"
            />
          </svg>
          {/* 核心字符 DOM 原生层：免受 SVG 模糊光栅化，享受系统顶级字形微调 */}
          <div className="mao-gauge-center-badge">
            <span className="mao-gauge-center-num">{Math.round(pct)}</span>
            <span className="mao-gauge-center-unit mao-gauge-pct">%</span>
          </div>
        </div>
      );
    }

    /* ------------------------------------------------------------------ *
     * 2. 平均 CPU - 5 柱声谱音量均衡器 (超采样 100x100)
     * ------------------------------------------------------------------ */
    case "cpu": {
      const cpu = Math.min(100, Math.max(0, avgCpu));
      const barProfiles = [
        { x: 13, maxH: 42, weight: 0.72 },
        { x: 29, maxH: 58, weight: 0.94 },
        { x: 45, maxH: 66, weight: 1.0 },
        { x: 61, maxH: 54, weight: 0.86 },
        { x: 77, maxH: 38, weight: 0.65 },
      ];
      // 静态美化状态：均衡声谱饱满黄金曲线，实心与顶部虚影保持和谐呼吸空间（约 60% 充实感，留出清晰暗轨）
      const staticHeights = [20, 36, 44, 32, 18];

      return (
        <svg
          viewBox="0 0 100 100"
          className="mao-micro-svg mao-micro-bars"
          aria-hidden="true"
        >
          {barProfiles.map((b, i) => {
            const currentH = isStatic
              ? staticHeights[i]
              : Math.max(6, Math.round(b.maxH * (cpu / 100) * b.weight));
            const yPos = 82 - currentH;
            const trackY = 82 - b.maxH;

            return (
              <g key={i}>
                <rect
                  x={b.x}
                  y={trackY}
                  width="10"
                  height={b.maxH}
                  rx="5"
                  fill="currentColor"
                  className="mao-bar-track"
                />
                <rect
                  x={b.x}
                  y={yPos}
                  width="10"
                  height={currentH}
                  rx="5"
                  fill="currentColor"
                  className="mao-bar-fill"
                />
              </g>
            );
          })}
        </svg>
      );
    }

    /* ------------------------------------------------------------------ *
     * 3. 活跃连接 - 双通道集群密度自适应协议环 (TCP 外环 + UDP 内环)
     * ------------------------------------------------------------------ */
    case "connections": {
      const nodeCount = Math.max(1, onlineNodes || totalNodes || 1);
      const avgTcp = totalTcpConn / nodeCount;
      const avgUdp = totalUdpConn / nodeCount;

      const dynamicTcpRatio = Math.min(0.96, Math.max(0.12, (Math.log10(Math.max(1, avgTcp)) - 1) / 3));
      const dynamicUdpRatio = Math.min(0.96, Math.max(0.12, (Math.log10(Math.max(1, avgUdp)) - 0.5) / 2.5));

      // 静态美化状态：呈现饱满且层叠呼应的雷达扫描双环（外环 ~78%、内环 ~52%），彻底告别闲置或低连接数时的暗色虚影
      const tcpRatio = isStatic ? 0.78 : dynamicTcpRatio;
      const udpRatio = isStatic ? 0.52 : dynamicUdpRatio;

      const rOuter = 41;
      const cOuter = 2 * Math.PI * rOuter; // ~257.61
      const tcpArc = cOuter * tcpRatio;

      const rInner = 25;
      const cInner = 2 * Math.PI * rInner; // ~157.08
      const udpArc = cInner * udpRatio;

      return (
        <svg
          viewBox="0 0 100 100"
          className="mao-micro-svg mao-micro-conn"
          aria-hidden="true"
        >
          {/* 外环 TCP 轨道与能量弧 */}
          <circle
            cx="50"
            cy="50"
            r={rOuter}
            fill="none"
            stroke="currentColor"
            strokeWidth="9.2"
            className="mao-conn-track-outer"
          />
          <circle
            cx="50"
            cy="50"
            r={rOuter}
            fill="none"
            stroke="currentColor"
            strokeWidth="9.2"
            strokeLinecap="round"
            strokeDasharray={`${tcpArc} ${cOuter}`}
            transform="rotate(-90 50 50)"
            className="mao-conn-fill-tcp"
          />

          {/* 内环 UDP 轨道与能量弧 */}
          <circle
            cx="50"
            cy="50"
            r={rInner}
            fill="none"
            stroke="currentColor"
            strokeWidth="7.2"
            className="mao-conn-track-inner"
          />
          <circle
            cx="50"
            cy="50"
            r={rInner}
            fill="none"
            stroke="currentColor"
            strokeWidth="7.2"
            strokeLinecap="round"
            strokeDasharray={`${udpArc} ${cInner}`}
            transform="rotate(-90 50 50)"
            className="mao-conn-fill-udp"
          />

          {/* 中心网络粒子中枢 */}
          <circle cx="50" cy="50" r="5.5" fill="currentColor" className="mao-conn-hub" />
        </svg>
      );
    }

    /* ------------------------------------------------------------------ *
     * 4. 硬盘用量 - 立式机架刀片阵列 (Vertical Blade Enclosure: 上3下3)
     * ------------------------------------------------------------------ */
    case "disk": {
      const pct = Math.min(100, Math.max(0, diskPct));
      const totalBlocks = 6;
      const filledBlocks = isStatic
        ? totalBlocks // 静态美化状态：点亮全部 6 个立式硬盘刀片槽位，呈现满配机架工业美学
        : Math.min(totalBlocks, Math.round((pct / 100) * totalBlocks));

      // 6 个立式服务器刀片插槽：上排 3 个，下排 3 个
      // 保持与首页「服务器集群」徽章相同的立式 1:2 黄金比例，底部带有精准统一的 LED 伺服指示灯孔
      const blades = [
        { x: 18, y: 16, w: 16, h: 30 },
        { x: 42, y: 16, w: 16, h: 30 },
        { x: 66, y: 16, w: 16, h: 30 },
        { x: 18, y: 54, w: 16, h: 30 },
        { x: 42, y: 54, w: 16, h: 30 },
        { x: 66, y: 54, w: 16, h: 30 },
      ];

      return (
        <svg
          viewBox="0 0 100 100"
          className="mao-micro-svg mao-micro-disk"
          aria-hidden="true"
        >
          {blades.map((b, i) => {
            const isFilled = i < filledBlocks;
            const isLatest = !isStatic && i === filledBlocks - 1;
            const ledX = b.x + b.w / 2;
            const ledY = b.y + b.h - 6.5;

            return (
              <g
                key={i}
                className={`mao-disk-bay ${isFilled ? "is-filled" : "is-empty"}${isLatest ? " is-latest" : ""}`}
              >
                {/* 立式刀片机身：已填充为高能实体色，未填充为空闲暗轨背景虚影 + 柔和机架轮廓 */}
                <rect
                  x={b.x}
                  y={b.y}
                  width={b.w}
                  height={b.h}
                  rx="3"
                  className="mao-disk-chassis"
                />
                {/* 刀片底部统一 LED 伺服指示微灯 */}
                <circle
                  cx={ledX}
                  cy={ledY}
                  r="1.7"
                  className="mao-disk-led"
                />
              </g>
            );
          })}
        </svg>
      );
    }

    /* ------------------------------------------------------------------ *
     * 5. 最近重启 - 拟真心电滤波遥测波形 (Vital Telemetry ECG Trace)
     *    业务认知：客观表达节点维护重启后「系统生命脉冲信号平稳存活、心跳在线」；
     *    视觉表现：波形常态完整呈现，5.5s 极缓荧光深呼吸，不晃眼、不机械重复；
     *    悬浮卡片时脉冲辉光瞬间增亮响应，在 Retina 屏 1x 比例下零锯齿、科技质感拉满。
     * ------------------------------------------------------------------ */
    case "uptime": {
      return (
        <svg
          viewBox="0 0 100 64"
          className="mao-micro-svg mao-micro-uptime-ecg"
          aria-hidden="true"
          data-reboot-sec={recentRebootSeconds}
        >
          {/* 医疗示波滤波背景微网格 */}
          <line x1="2" y1="16" x2="98" y2="16" className="mao-ecg-grid" strokeDasharray="2 2" />
          <line x1="2" y1="32" x2="98" y2="32" className="mao-ecg-grid-axis" strokeDasharray="3 2" />
          <line x1="2" y1="48" x2="98" y2="48" className="mao-ecg-grid" strokeDasharray="2 2" />

          <line x1="18" y1="6" x2="18" y2="58" className="mao-ecg-grid" strokeDasharray="2 2" />
          <line x1="42" y1="6" x2="42" y2="58" className="mao-ecg-grid" strokeDasharray="2 2" />
          <line x1="68" y1="6" x2="68" y2="58" className="mao-ecg-grid" strokeDasharray="2 2" />
          <line x1="92" y1="6" x2="92" y2="58" className="mao-ecg-grid" strokeDasharray="2 2" />

          {/* 静态淡轨底衬 */}
          <path
            d="M 2 32 L 20 32 Q 25 27, 29 32 T 33 32 L 38 32 L 42 38 L 49 8 L 56 54 L 60 32 L 65 32 Q 72 23, 78 32 L 96 32"
            className="mao-ecg-bg-track"
          />

          {/* 荧光余辉滤波发散光层 (Phosphor Glow: 5.5s 极缓呼吸) */}
          <path
            d="M 2 32 L 20 32 Q 25 27, 29 32 T 33 32 L 38 32 L 42 38 L 49 8 L 56 54 L 60 32 L 65 32 Q 72 23, 78 32 L 96 32"
            className="mao-ecg-glow"
          />

          {/* 核心清晰心电脉冲线条（波形始终完整，纯线条轻柔呼吸，零圆点） */}
          <path
            d="M 2 32 L 20 32 Q 25 27, 29 32 T 33 32 L 38 32 L 42 38 L 49 8 L 56 54 L 60 32 L 65 32 Q 72 23, 78 32 L 96 32"
            className="mao-ecg-trace"
            stroke="currentColor"
          />
        </svg>
      );
    }

    /* ------------------------------------------------------------------ *
     * 6. 实时带宽 - HUD 微型双轨平滑贝塞尔实时速率曲线
     * ------------------------------------------------------------------ */
    case "bandwidth": {
      return (
        <BandwidthMicroVisual
          metric={metric}
          isStatic={isStatic}
          netUp={netUp}
          netDown={netDown}
        />
      );
    }

    /* ------------------------------------------------------------------ *
     * 7. 节点在线 (Nodes Online) - 集群心跳遥测多阶脉冲微图 (Cluster Keepalive Telemetry)
     *    1) 100% 全在线：饱满规律的集群双心跳连续生命律动波 (Peak 1 + Peak 2 齐峰并起)；
     *    2) 部分离线 (1%~99%)：主峰挺立维持调度 + 次级脉冲呈心律阻滞缺损 (Dropped/Depressed Beat)；
     *    3) 全离线 (0%)：微型弱脉冲 (Agonal Beat / 濒死微弱信标，仅单次 26px 钝化弱脉冲，既不突兀空旷又具强警示感)。
     * ------------------------------------------------------------------ */
    case "nodes": {
      const pct = Math.min(100, Math.max(0, onlinePct));
      const isAllOffline = totalNodes > 0 ? onlineNodes === 0 : onlinePct <= 0;
      const hasOffline = isAllOffline || offlineNodes > 0 || pct < 100;

      // 100% 全在线：饱满坚挺的集群双脉冲连续生命波 (Peak 1 at x=27 y=6..58, Peak 2 at x=68 y=8..54)
      const normalPath =
        "M 2 32 L 10 32 Q 14 26, 17 32 L 20 32 L 23 37 L 27 6 L 33 58 L 37 32 Q 42 20, 48 32 L 53 32 Q 57 26, 60 32 L 64 32 L 67 37 L 71 8 L 76 54 L 80 32 Q 85 22, 90 32 L 98 32";

      // 部分离线 (1% ~ 99%)：主脉冲依然挺拔，次级脉冲呈现显著的心律阻滞与ST缺血下凹段 (Dropped / Depressed Beat)
      const offlinePath =
        "M 2 32 L 10 32 Q 14 26, 17 32 L 20 32 L 23 37 L 27 6 L 33 58 L 37 32 Q 42 20, 48 32 L 53 32 L 60 32 L 64 36 L 68 15 L 74 48 L 78 32 L 83 38 L 89 38 L 94 32 L 98 32";

      // 全离线 (0%)：濒死微型弱脉冲 (Single Low/Agonal Pulse，高度压缩至 26px，象征孤立存活信标，绝不空洞)
      const allOfflinePath =
        "M 2 32 L 24 32 Q 30 28, 35 32 L 40 32 L 44 36 L 49 18 L 54 44 L 58 32 Q 64 26, 70 32 L 98 32";

      const wavePath = isAllOffline ? allOfflinePath : hasOffline ? offlinePath : normalPath;
      const statusClass = isAllOffline ? " has-all-offline has-offline" : hasOffline ? " has-offline" : "";

      return (
        <svg
          viewBox="0 0 100 64"
          className={`mao-micro-svg mao-micro-nodes-ecg mao-micro-uptime-ecg${statusClass}`}
          aria-hidden="true"
          data-online-pct={onlinePct}
        >
          {/* 集群遥测示波微网格 */}
          <line x1="2" y1="16" x2="98" y2="16" className="mao-ecg-grid" strokeDasharray="2 2" />
          <line x1="2" y1="32" x2="98" y2="32" className="mao-ecg-grid-axis" strokeDasharray="3 2" />
          <line x1="2" y1="48" x2="98" y2="48" className="mao-ecg-grid" strokeDasharray="2 2" />

          <line x1="16" y1="6" x2="16" y2="58" className="mao-ecg-grid" strokeDasharray="2 2" />
          <line x1="38" y1="6" x2="38" y2="58" className="mao-ecg-grid" strokeDasharray="2 2" />
          <line x1="62" y1="6" x2="62" y2="58" className="mao-ecg-grid" strokeDasharray="2 2" />
          <line x1="84" y1="6" x2="84" y2="58" className="mao-ecg-grid" strokeDasharray="2 2" />

          {/* 静态淡轨底衬 */}
          <path d={wavePath} className="mao-ecg-bg-track" />

          {/* 荧光余辉滤波发散光层 (Phosphor Glow: 5.5s 极缓呼吸) */}
          <path d={wavePath} className="mao-ecg-glow" />

          {/* 核心清晰心电脉冲线条 */}
          <path d={wavePath} className="mao-ecg-trace" stroke="currentColor" />
        </svg>
      );
    }

    /* ------------------------------------------------------------------ *
     * 8. 资产总值 - 预算流光环 (270° 超采样) + 原生 DOM 金融徽章
     * ------------------------------------------------------------------ */
    case "asset": {
      const remaining = costSummary?.remainingCny ?? 470;
      const total = costSummary?.totalOriginalPriceCny ?? 788;
      const ratio = total > 0 ? Math.min(1, Math.max(0.1, remaining / total)) : 0.6;
      const radius = 41;
      const arcAngle = 270;
      const circumference = 2 * Math.PI * radius; // ~257.61
      const arcLen = circumference * (arcAngle / 360); // ~193.21
      const dashOffset = arcLen * (1 - ratio);

      return (
        <div className="mao-micro-stage">
          <svg
            viewBox="0 0 100 100"
            className="mao-micro-svg mao-micro-asset"
            aria-hidden="true"
          >
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="9.6"
              strokeLinecap="round"
              strokeDasharray={`${arcLen} ${circumference}`}
              transform="rotate(135 50 50)"
              className="mao-asset-track"
            />
            <circle
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="9.6"
              strokeLinecap="round"
              strokeDasharray={`${arcLen} ${circumference}`}
              strokeDashoffset={dashOffset}
              transform="rotate(135 50 50)"
              className="mao-asset-fill"
            />
          </svg>
          {/* 货币符号原生 DOM 层 */}
          <div className="mao-gauge-center-badge">
            <span className="mao-asset-symbol">{CURRENCY_SYMBOLS[costCurrency] || "¥"}</span>
          </div>
        </div>
      );
    }

    /* ------------------------------------------------------------------ *
     * 9. 计算核心 - 精密微架构处理单元 (Tabler cpu-2 纯线条版)
     * ------------------------------------------------------------------ */
    case "cores": {
      return (
        <svg
          viewBox="0 0 24 24"
          className="mao-micro-svg mao-micro-cores"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {/* 芯片外封装基座 */}
          <rect x="5" y="5" width="14" height="14" rx="1.5" />
          {/* 内部 4 角光刻回路 */}
          <path d="M8 10v-2h2m6 6v2h-2m-4 0h-2v-2m8 -4v-2h-2" />
          {/* 四边 8 根精密外部引脚 */}
          <path d="M3 10h2" />
          <path d="M3 14h2" />
          <path d="M10 3v2" />
          <path d="M14 3v2" />
          <path d="M21 10h-2" />
          <path d="M21 14h-2" />
          <path d="M14 21v-2" />
          <path d="M10 21v-2" />
        </svg>
      );
    }

    /* ------------------------------------------------------------------ *
     * 10. 活跃进程 - 终端级联任务堆栈 (Terminal Task Cascade)
     *     层叠微型终端执行窗口 + 命令提示符 `>_` 与执行任务条；
     *     呼应卡片左上角终端符号，呈现多终端并发执行科技感，彻底告别圆圈。
     * ------------------------------------------------------------------ */
    case "process": {
      return (
        <svg
          viewBox="0 0 100 68"
          className="mao-micro-svg mao-micro-proc-cascade"
          aria-hidden="true"
        >
          {/* 背景堆栈层 1 */}
          <rect
            x="22"
            y="8"
            width="68"
            height="34"
            rx="4"
            fill="currentColor"
            className="mao-proc-stack-1"
          />
          {/* 中间堆栈层 2 */}
          <rect
            x="14"
            y="18"
            width="68"
            height="34"
            rx="4"
            fill="currentColor"
            className="mao-proc-stack-2"
          />
          {/* 前景主终端活动窗口 3 */}
          <rect
            x="6"
            y="28"
            width="72"
            height="34"
            rx="4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            className="mao-proc-window"
          />
          {/* 终端顶栏分割线 */}
          <line
            x1="6"
            y1="36"
            x2="78"
            y2="36"
            stroke="currentColor"
            strokeWidth="1"
            className="mao-proc-titlebar"
          />
          {/* 终端命令符提示 >_ */}
          <polyline
            points="14,44 19,48 14,52"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="mao-proc-prompt-arrow"
          />
          <line
            x1="24"
            y1="52"
            x2="32"
            y2="52"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            className="mao-proc-prompt-dash"
          />
          {/* 执行中的子任务微条 */}
          <rect
            x="38"
            y="45"
            width="32"
            height="6"
            rx="2"
            fill="currentColor"
            className="mao-proc-task-bar"
          />
        </svg>
      );
    }

    /* ------------------------------------------------------------------ *
     * 12. 三网丢包 - 三网专属脉冲立柱微图 (Cellular Trigram Bar)
     * ------------------------------------------------------------------ */
    case "loss": {
      const ct = ctLoss ?? 0;
      const cu = cuLoss ?? 0;
      const cm = cmLoss ?? 0;

      const pillars = [
        { key: "ct", label: "CT", loss: ct, x: 14 },
        { key: "cu", label: "CU", loss: cu, x: 41 },
        { key: "cm", label: "CM", loss: cm, x: 68 },
      ];

      // 静态美化形态：黄金起伏波段 [20, 38, 56]，三色阶梯展示 [good, warning, error]
      const staticHeights = [20, 38, 56];
      const staticTiers = ["good", "warning", "error"] as const;

      return (
        <svg
          viewBox="0 0 100 100"
          className="mao-micro-svg mao-micro-trigram"
          aria-hidden="true"
        >
          {/* SAO 战术 HUD 标尺虚线：25% 与 50% 刻度参考 */}
          <line
            x1="8"
            y1="28"
            x2="92"
            y2="28"
            stroke="currentColor"
            strokeDasharray="2 3"
            opacity="0.15"
            strokeWidth="1"
          />
          <line
            x1="8"
            y1="50"
            x2="92"
            y2="50"
            stroke="currentColor"
            strokeDasharray="2 3"
            opacity="0.15"
            strokeWidth="1"
          />

          {pillars.map((p, i) => {
            const h = isStatic
              ? staticHeights[i]
              : p.loss > 0
                ? Math.min(62, Math.max(12, Math.round(12 + (p.loss / 100) * 50)))
                : 10;
            const yPos = 74 - h;
            const tier = isStatic ? staticTiers[i] : getLossTier(p.loss);

            return (
              <g key={p.key} className="mao-trigram-pillar" data-tier={tier}>
                {/* 柱槽背景轨道 (暗轨) */}
                <rect
                  x={p.x}
                  y={12}
                  width="18"
                  height="62"
                  rx="4"
                  fill="currentColor"
                  className="mao-trigram-track"
                />
                {/* 实时活跃能量柱 (一体化平滑胶囊柱，移除突兀白线) */}
                <rect
                  x={p.x}
                  y={yPos}
                  width="18"
                  height={h}
                  rx="4"
                  className="mao-trigram-fill"
                />
                {/* 运营商微字标: CT / CU / CM (居中留出充裕呼吸间距) */}
                <text
                  x={p.x + 9}
                  y="88"
                  textAnchor="middle"
                  className="mao-trigram-label"
                  fill="currentColor"
                  fontSize="9.5"
                  fontWeight="700"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"
                >
                  {p.label}
                </text>
              </g>
            );
          })}
        </svg>
      );
    }

    default:
      return null;
  }
};

/* ------------------------------------------------------------------ *
 * 实时带宽微图专属组件：流体交织贝塞尔曲线 (BandwidthMicroVisual)
 * 1. 静态模式：完美呈现用户最喜爱的饱满双轨三次贝塞尔曲面与信标粒子；
 * 2. 动态模式：通过轻量 requestAnimationFrame 计算左向相移波场，
 *    上行 (TX, 青蓝) 与下行 (RX, 浅紫) 采用错相位双频谐波，自然交织、穿插缠绕；
 *    右侧端点信标粒子与 RX 主下行曲线实时末端严格数学咬合 (cy = y_rx(100))，永不脱节；
 *    高度随真实上/下行网速对数平滑平移过度，杜绝任何机械顿挫与抖动。
 * ------------------------------------------------------------------ */
interface BandwidthMicroVisualProps {
  metric: OverviewCardId;
  isStatic: boolean;
  netUp?: number;
  netDown?: number;
}

// 8 个采样点：横向从 0 延伸至 112 (向右延伸超出视口 104)，计算量微乎其微
const X_POINTS = [0, 16, 32, 48, 64, 80, 96, 112];
const SPARK_VIEW_W = 104;
const SPARK_VIEW_H = 76;

// 三次贝塞尔拟合算法 (Catmull-Rom 导数连续转换，直接写入 Canvas2D 路径，零字符串分配与零 SVG 布局回流)
function traceSplinePath(
  ctx: CanvasRenderingContext2D,
  pts: ReadonlyArray<{ x: number; y: number }>,
): void {
  const n = pts.length;
  if (n < 2) return;
  const first = pts[0]!;
  const second = pts[1]!;
  const last = pts[n - 1]!;
  const prevLast = pts[n - 2]!;
  const ghostStartX = 2 * first.x - second.x;
  const ghostStartY = 2 * first.y - second.y;
  const ghostEndX = 2 * last.x - prevLast.x;
  const ghostEndY = 2 * last.y - prevLast.y;

  ctx.moveTo(first.x, first.y);
  for (let i = 0; i < n - 1; i++) {
    const p0x = i === 0 ? ghostStartX : pts[i - 1]!.x;
    const p0y = i === 0 ? ghostStartY : pts[i - 1]!.y;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3x = i + 2 >= n ? ghostEndX : pts[i + 2]!.x;
    const p3y = i + 2 >= n ? ghostEndY : pts[i + 2]!.y;

    const cp1x = p1.x + (p2.x - p0x) / 6;
    const cp1y = p1.y + (p2.y - p0y) / 6;
    const cp2x = p2.x - (p3x - p1.x) / 6;
    const cp2y = p2.y - (p3y - p1.y) / 6;

    ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, p2.x, p2.y);
  }
}

function colorWithAlpha(cssColor: string, alpha: number): string {
  const rgbMatch = cssColor.match(
    /rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i,
  );
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  }
  const hex = cssColor.trim();
  if (hex.startsWith("#")) {
    const raw = hex.slice(1);
    const full =
      raw.length === 3
        ? raw
            .split("")
            .map((c) => c + c)
            .join("")
        : raw;
    if (full.length >= 6) {
      const r = parseInt(full.slice(0, 2), 16);
      const g = parseInt(full.slice(2, 4), 16);
      const b = parseInt(full.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return `rgba(${r}, ${g}, ${b}, ${alpha})`;
      }
    }
  }
  return cssColor;
}

const BANDWIDTH_FRAME_INTERVAL_MS = 31.5;

const computeBandwidthWaveMetrics = (bytes: number) => {
  if (bytes <= 512) return { scale: 0.22, speedWeight: 0.5 };
  const logVal = Math.log10(bytes / 512) / Math.log10(104857600 / 512); // 0 ~ 1
  const clamped = Math.min(1.0, Math.max(0, logVal));
  const scale = 0.22 + clamped * 0.93; // 0.22 ~ 1.15
  const speedWeight = 0.5 + clamped * 1.8; // 0.5x ~ 2.3x
  return { scale, speedWeight };
};

const BandwidthMicroVisual: React.FC<BandwidthMicroVisualProps> = ({
  metric,
  isStatic,
  netUp = 0,
  netDown = 0,
}) => {
  const gradRxId = `mao-spark-grad-rx-${metric}`;
  const gradTxId = `mao-spark-grad-tx-${metric}`;
  const maskId = `mao-spark-fade-mask-${metric}`;

  // 静态模式下的经典曲线 (横向完整延展，左右两端自然隐退)
  const staticTxArea = "M 0 70 L 0 56 C 14 54, 20 50, 28 50 C 36 50, 42 56, 50 56 C 58 56, 66 42, 74 40 C 82 38, 90 44, 100 32 C 104 28, 108 26, 112 24 L 112 70 Z";
  const staticTxLine = "M 0 56 C 14 54, 20 50, 28 50 C 36 50, 42 56, 50 56 C 58 56, 66 42, 74 40 C 82 38, 90 44, 100 32 C 104 28, 108 26, 112 24";
  const staticRxArea = "M 0 70 L 0 62 C 12 60, 16 52, 24 48 C 32 44, 36 40, 44 34 C 52 28, 58 44, 66 42 C 74 40, 78 24, 88 18 C 94 14, 98 16, 100 16 C 104 16, 108 20, 112 24 L 112 70 Z";
  const staticRxLine = "M 0 62 C 12 60, 16 52, 24 48 C 32 44, 36 40, 44 34 C 52 28, 58 44, 66 42 C 74 40, 78 24, 88 18 C 94 14, 98 16, 100 16 C 104 16, 108 20, 112 24";

  // 动态模式改由轻量高 DPI Canvas 绘制波场与脉冲点，静态网格保留在底层 SVG，
  // 彻底消除每帧 SVG path/mask 重排与软件遮罩光栅化（Layout 降至 0ms）
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const txProbeRef = useRef<SVGPathElement | null>(null);
  const rxProbeRef = useRef<SVGPathElement | null>(null);
  const dotProbeRef = useRef<SVGCircleElement | null>(null);

  // 目标网速写入 ref，WS 每秒推流时平滑收敛而不撕裂重建 rAF 循环
  const targetsRef = useRef({ txScale: 0.55, rxScale: 0.65, flowSpeed: 1.0 });
  const txMetrics = computeBandwidthWaveMetrics(Math.max(0, netUp));
  const rxMetrics = computeBandwidthWaveMetrics(Math.max(0, netDown));
  targetsRef.current.txScale = txMetrics.scale;
  targetsRef.current.rxScale = rxMetrics.scale;
  targetsRef.current.flowSpeed = Math.max(txMetrics.speedWeight, rxMetrics.speedWeight);

  // 真实网速缩放与流速平滑阻尼跟踪
  const trackerRef = useRef({
    rxScale: 0.65,
    txScale: 0.55,
    flowSpeed: 1.0,
  });
  const timeRef = useRef(0);
  const pulsePhaseRef = useRef(0);

  useEffect(() => {
    if (isStatic) return;
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let sleepTimer = 0;
    let lastTimestamp = performance.now();
    let pageVisible =
      typeof document === "undefined" || document.visibilityState !== "hidden";
    let inViewport = true;
    let pixW = 0;
    let pixH = 0;

    // 预分配采样点数组，零逐帧对象分配
    const rxPts = X_POINTS.map((x) => ({ x, y: 40 }));
    const txPts = X_POINTS.map((x) => ({ x, y: 40 }));

    let txColor = "#38bdf8";
    let rxColor = "#10b981";
    let dotColor = "#10b981";
    let txAreaGrad: CanvasGradient | null = null;
    let rxAreaGrad: CanvasGradient | null = null;
    let lastRxGradAlpha = -1;

    const fadeMaskGrad = ctx.createLinearGradient(0, 0, SPARK_VIEW_W, 0);
    fadeMaskGrad.addColorStop(0, "rgba(255, 255, 255, 0)");
    fadeMaskGrad.addColorStop(0.14, "rgba(255, 255, 255, 0.7)");
    fadeMaskGrad.addColorStop(0.25, "rgba(255, 255, 255, 1)");
    fadeMaskGrad.addColorStop(0.82, "rgba(255, 255, 255, 1)");
    fadeMaskGrad.addColorStop(0.92, "rgba(255, 255, 255, 0.1)");
    fadeMaskGrad.addColorStop(0.96, "rgba(255, 255, 255, 0)");
    fadeMaskGrad.addColorStop(1, "rgba(255, 255, 255, 0)");

    const readPaletteColors = () => {
      const baseColor = getComputedStyle(wrap).color || "#10b981";
      const readStroke = (el: Element | null, fallback: string) => {
        if (!el) return fallback;
        const s = getComputedStyle(el).stroke;
        return s && s !== "none" ? s : fallback;
      };
      const readFill = (el: Element | null, fallback: string) => {
        if (!el) return fallback;
        const f = getComputedStyle(el).fill;
        return f && f !== "none" ? f : fallback;
      };
      txColor = readStroke(txProbeRef.current, "#38bdf8");
      rxColor = readStroke(rxProbeRef.current, baseColor);
      dotColor = readFill(dotProbeRef.current, rxColor);

      const gTx = ctx.createLinearGradient(0, 15, 0, 70);
      gTx.addColorStop(0, colorWithAlpha(txColor, 0.35));
      gTx.addColorStop(1, colorWithAlpha(txColor, 0));
      txAreaGrad = gTx;
      rxAreaGrad = null;
      lastRxGradAlpha = -1;
    };

    const syncCanvasSize = () => {
      const cssW = wrap.clientWidth || 52;
      const cssH = wrap.clientHeight || 38;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.max(1, Math.round(cssW * dpr));
      const nextH = Math.max(1, Math.round(cssH * dpr));
      if (nextW !== pixW || nextH !== pixH) {
        pixW = nextW;
        pixH = nextH;
        canvas.width = pixW;
        canvas.height = pixH;
      }
    };

    const stopRaf = () => {
      if (sleepTimer) {
        window.clearTimeout(sleepTimer);
        sleepTimer = 0;
      }
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    const canRun = () => pageVisible && inViewport;

    const scheduleNext = (refNow = performance.now()) => {
      if (!canRun() || sleepTimer || rafId) return;
      const remaining = BANDWIDTH_FRAME_INTERVAL_MS - (refNow - lastTimestamp);
      if (remaining <= 6) {
        rafId = requestAnimationFrame(loop);
        return;
      }
      const waitMs = Math.max(4, Math.floor(remaining - 4));
      sleepTimer = window.setTimeout(() => {
        sleepTimer = 0;
        if (canRun() && !rafId) {
          rafId = requestAnimationFrame(loop);
        }
      }, waitMs);
    };

    const drawFrame = () => {
      if (pixW <= 0 || pixH <= 0) return;
      const sRx = trackerRef.current.rxScale;
      const sTx = trackerRef.current.txScale;
      const t = timeRef.current;

      for (let i = 0; i < X_POINTS.length; i++) {
        const x = X_POINTS[i]!;
        const p1 = (2 * Math.PI * x) / 76 + t * 1.25;
        const p2 = (2 * Math.PI * x) / 44 + t * 1.85;

        const shapeRx = 0.52 + 0.36 * Math.sin(p1) + 0.16 * Math.sin(p2);
        const rxH = 6 + 42 * sRx * shapeRx;
        rxPts[i]!.y = Math.min(68, Math.max(15, 68 - rxH));

        const shapeTx = 0.48 + 0.33 * Math.sin(p1 + 2.3) + 0.18 * Math.sin(p2 - 1.4);
        const txH = 5 + 35 * sTx * shapeTx;
        txPts[i]!.y = Math.min(68, Math.max(17, 68 - txH));
      }

      const rxOpacity = 0.3 + Math.min(0.35, sRx * 0.3);
      if (!rxAreaGrad || Math.abs(rxOpacity - lastRxGradAlpha) >= 0.015) {
        lastRxGradAlpha = rxOpacity;
        const gRx = ctx.createLinearGradient(0, 15, 0, 70);
        gRx.addColorStop(0, colorWithAlpha(rxColor, rxOpacity));
        gRx.addColorStop(1, colorWithAlpha(rxColor, 0));
        rxAreaGrad = gRx;
      }

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, pixW, pixH);
      ctx.setTransform(pixW / SPARK_VIEW_W, 0, 0, pixH / SPARK_VIEW_H, 0, 0);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // 1. TX 填充面积 + 曲线
      if (txAreaGrad) {
        ctx.beginPath();
        traceSplinePath(ctx, txPts);
        ctx.lineTo(112, 70);
        ctx.lineTo(0, 70);
        ctx.closePath();
        ctx.fillStyle = txAreaGrad;
        ctx.fill();
      }
      ctx.beginPath();
      traceSplinePath(ctx, txPts);
      ctx.strokeStyle = txColor;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // 2. RX 填充面积 + 曲线
      if (rxAreaGrad) {
        ctx.beginPath();
        traceSplinePath(ctx, rxPts);
        ctx.lineTo(112, 70);
        ctx.lineTo(0, 70);
        ctx.closePath();
        ctx.fillStyle = rxAreaGrad;
        ctx.fill();
      }
      ctx.beginPath();
      traceSplinePath(ctx, rxPts);
      ctx.strokeStyle = rxColor;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      // 3. 左右双向无界平滑渐隐遮罩 (与静态 SVG mask 曲线参数完全一致)
      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = fadeMaskGrad;
      ctx.fillRect(0, 0, SPARK_VIEW_W, SPARK_VIEW_H);
      ctx.globalCompositeOperation = "source-over";

      // 4. 右侧活跃端点高光粒子与呼吸雷达扩散环：严格咬合 x=96 处采样点 (rxPts[6])
      const dotY = rxPts[6]!.y;
      const p = pulsePhaseRef.current;
      const eased = 1 - Math.pow(1 - p, 2.2);
      ctx.beginPath();
      ctx.arc(96, dotY, 3.6 + eased * 6.0, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.globalAlpha = 0.4 * (1 - eased);
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(96, dotY, 3.6, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
    };

    const loop = (now: number) => {
      rafId = 0;
      if (!canRun()) return;

      const elapsedMs = now - lastTimestamp;
      if (elapsedMs >= 0 && elapsedMs < BANDWIDTH_FRAME_INTERVAL_MS) {
        scheduleNext(now);
        return;
      }

      const dt = Math.min(0.08, Math.max(0, elapsedMs / 1000));
      lastTimestamp = now;

      // 帧率无关流体惯性阻尼跟随（等价于 60fps 下的 0.04 步进）
      const blend = 1 - Math.exp(-dt * 2.45);
      const { txScale: targetTxScale, rxScale: targetRxScale, flowSpeed: targetSpeed } = targetsRef.current;
      trackerRef.current.rxScale += (targetRxScale - trackerRef.current.rxScale) * blend;
      trackerRef.current.txScale += (targetTxScale - trackerRef.current.txScale) * blend;
      trackerRef.current.flowSpeed += (targetSpeed - trackerRef.current.flowSpeed) * blend;

      const curSpeed = trackerRef.current.flowSpeed;
      timeRef.current += dt * curSpeed * 1.15;
      const pulseDur = Math.max(0.9, 2.4 - curSpeed * 0.6);
      pulsePhaseRef.current = (pulsePhaseRef.current + dt / pulseDur) % 1;

      drawFrame();
      scheduleNext(now);
    };

    const ensureRunning = () => {
      if (canRun()) {
        if (!rafId && !sleepTimer) {
          lastTimestamp = performance.now();
          rafId = requestAnimationFrame(loop);
        }
      } else {
        stopRaf();
      }
    };

    const onVisibility = () => {
      pageVisible = document.visibilityState !== "hidden";
      ensureRunning();
    };
    document.addEventListener("visibilitychange", onVisibility);

    const resizeObserver =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            syncCanvasSize();
            drawFrame();
          })
        : null;
    resizeObserver?.observe(wrap);

    const themeObserver =
      typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            readPaletteColors();
            drawFrame();
          })
        : null;
    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-appearance", "data-palette"],
    });
    const paletteHost = wrap.closest("[data-palette]");
    if (paletteHost && paletteHost !== document.documentElement) {
      themeObserver?.observe(paletteHost, {
        attributes: true,
        attributeFilter: ["data-palette"],
      });
    }

    let observer: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const entry = entries[entries.length - 1];
          if (entry) {
            inViewport = entry.isIntersecting;
            ensureRunning();
          }
        },
        { rootMargin: "80px 0px" },
      );
      observer.observe(wrap);
    }

    syncCanvasSize();
    readPaletteColors();
    drawFrame();
    ensureRunning();

    return () => {
      stopRaf();
      document.removeEventListener("visibilitychange", onVisibility);
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
      observer?.disconnect();
    };
  }, [isStatic]);

  if (isStatic) {
    return (
      <svg
        viewBox="0 0 104 76"
        className="mao-micro-svg mao-micro-sparkline"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradRxId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity={0.45} />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0.0" />
          </linearGradient>
          <linearGradient id={gradTxId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--traffic-spark-tx, #38bdf8)" stopOpacity="0.35" />
            <stop offset="100%" stopColor="var(--traffic-spark-tx, #38bdf8)" stopOpacity="0.0" />
          </linearGradient>
          <mask id={maskId}>
            <linearGradient id={`${maskId}-grad`} x1="0" y1="0" x2="104" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#fff" stopOpacity="0" />
              <stop offset="14%" stopColor="#fff" stopOpacity="0.7" />
              <stop offset="25%" stopColor="#fff" stopOpacity="1" />
              <stop offset="82%" stopColor="#fff" stopOpacity="1" />
              <stop offset="92%" stopColor="#fff" stopOpacity="0.1" />
              <stop offset="96%" stopColor="#fff" stopOpacity="0" />
              <stop offset="100%" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <rect x="0" y="0" width="104" height="76" fill={`url(#${maskId}-grad)`} />
          </mask>
        </defs>

        <g mask={`url(#${maskId})`}>
          <line x1="0" y1="24" x2="104" y2="24" stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" className="mao-spark-grid" />
          <line x1="0" y1="48" x2="104" y2="48" stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" className="mao-spark-grid" />
          <line x1="0" y1="70" x2="104" y2="70" stroke="currentColor" strokeWidth="1.2" className="mao-spark-axis" />
        </g>

        <g mask={`url(#${maskId})`}>
          <path d={staticTxArea} fill={`url(#${gradTxId})`} className="mao-spark-area-tx" />
          <path
            d={staticTxLine}
            fill="none"
            stroke="var(--traffic-spark-tx, #38bdf8)"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="mao-spark-line-tx"
          />
          <path d={staticRxArea} fill={`url(#${gradRxId})`} className="mao-spark-area-rx" />
          <path
            d={staticRxLine}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="mao-spark-line-rx"
          />
        </g>

        <g className="mao-bandwidth-dot-wrap">
          <circle cx="96" cy="16" r="3.6" fill="currentColor" className="mao-spark-dot" />
          <circle cx="96" cy="16" r="7.2" fill="currentColor" className="mao-spark-pulse" />
        </g>
      </svg>
    );
  }

  return (
    <div ref={wrapRef} className="mao-micro-sparkline-stage" aria-hidden="true">
      {/* 静态背景微网格与配色探针（永不逐帧修改 DOM，零 SVG 回流） */}
      <svg viewBox="0 0 104 76" className="mao-micro-svg mao-micro-sparkline">
        <defs>
          <mask id={maskId}>
            <linearGradient id={`${maskId}-grad`} x1="0" y1="0" x2="104" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#fff" stopOpacity="0" />
              <stop offset="14%" stopColor="#fff" stopOpacity="0.7" />
              <stop offset="25%" stopColor="#fff" stopOpacity="1" />
              <stop offset="82%" stopColor="#fff" stopOpacity="1" />
              <stop offset="92%" stopColor="#fff" stopOpacity="0.1" />
              <stop offset="96%" stopColor="#fff" stopOpacity="0" />
              <stop offset="100%" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <rect x="0" y="0" width="104" height="76" fill={`url(#${maskId}-grad)`} />
          </mask>
        </defs>
        <g mask={`url(#${maskId})`}>
          <line x1="0" y1="24" x2="104" y2="24" stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" className="mao-spark-grid" />
          <line x1="0" y1="48" x2="104" y2="48" stroke="currentColor" strokeWidth="1" strokeDasharray="3 3" className="mao-spark-grid" />
          <line x1="0" y1="70" x2="104" y2="70" stroke="currentColor" strokeWidth="1.2" className="mao-spark-axis" />
        </g>
        <g style={{ visibility: "hidden" }}>
          <path ref={txProbeRef} d="M 0 0" fill="none" stroke="var(--traffic-spark-tx, #38bdf8)" className="mao-spark-line-tx" />
          <path ref={rxProbeRef} d="M 0 0" fill="none" stroke="currentColor" className="mao-spark-line-rx" />
          <circle ref={dotProbeRef} cx="0" cy="0" r="0" fill="currentColor" className="mao-spark-dot" />
        </g>
      </svg>
      <canvas ref={canvasRef} className="mao-micro-sparkline-canvas" />
    </div>
  );
};

