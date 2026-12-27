<template>
  <div
    v-if="obj"
    class="fx-panel"
    :class="{ docked }"
    :style="docked ? undefined : { left: pos.x + 'px', top: pos.y + 'px' }"
  >
    <div class="fx-head" @mousedown="docked ? undefined : startDrag($event)">
      <span>
        效果栈
        <span v-if="kindLabelText" class="fx-kind">{{ kindLabelText }}</span>
      </span>
      <button @click.stop="collapsed = !collapsed">{{ collapsed ? '展开' : '收起' }}</button>
    </div>
    <div v-if="!collapsed" class="kt-fade-in">
      <div class="fx-section-label">图层属性</div>
      <div v-if="showFillOpacity" class="fx-scrub-row">
        <span>填充不透明</span>
        <input
          class="fx-slider"
          type="range"
          min="0"
          max="100"
          :value="fillOpacity"
          @input="
            obj.extension.fillOpacity = $event.target.value / 100;
            refresh();
          "
        />
        <b
          class="scrub"
          @mousedown="
            startScrub(
              $event,
              (v) => {
                obj.extension.fillOpacity = v / 100;
              },
              0,
              100,
              1,
              '%'
            )
          "
          @dblclick="
            editVal(
              $event,
              (v) => {
                obj.extension.fillOpacity = v / 100;
              },
              0,
              100
            )
          "
        >
          {{ fillOpacity }}%
        </b>
      </div>
      <div
        v-if="showFaceBrightness"
        class="fx-scrub-row"
        title="突破常规亮度：100% 正常，最高 300% 更亮更显眼"
      >
        <span>字面亮度</span>
        <input
          class="fx-slider"
          type="range"
          min="50"
          max="300"
          :value="faceBrightness"
          @input="setFaceBrightness($event.target.value)"
        />
        <b
          class="scrub"
          @mousedown="startScrub($event, (v) => setFaceBrightness(v), 50, 300, 1, '%')"
          @dblclick="editVal($event, (v) => setFaceBrightness(v), 50, 300)"
        >
          {{ faceBrightness }}%
        </b>
        <input
          type="color"
          :value="obj.extension.faceLightColor || '#ffffff'"
          title="亮度光色"
          @input="
            obj.extension.faceLightColor = $event.target.value;
            refresh();
          "
        />
        <button v-if="faceBrightness !== 100" class="fx-mini" @click="setFaceBrightness(100)">
          复位
        </button>
      </div>
      <div v-if="showScaleEffects" class="fx-row">
        <span>缩放效果</span>
        <label class="fx-scale-toggle" title="开：效果随对象缩放；关：描边/阴影等像素大小不变">
          <input
            type="checkbox"
            :checked="obj.extension.scaleEffects !== false"
            @change="toggleScaleEffects"
          />
          {{ obj.extension.scaleEffects !== false ? '跟随缩放' : '固定大小' }}
        </label>
      </div>
      <div v-if="isSvg" class="fx-svg-note">
        SVG 对象：效果按栅格化渲染显示；导出 SVG 时效果栈无法矢量化，会弹窗确认（要保留效果请导出
        PNG/JPG）。
      </div>
      <div v-if="showBlend" class="fx-row">
        <span>图层混合</span>
        <select :value="obj.globalCompositeOperation || 'source-over'" @change="setBlend">
          <option v-for="b in BLENDS" :key="b[0]" :value="b[0]">{{ b[1] }}</option>
        </select>
      </div>
      <div
        v-for="e in sortedStack"
        :key="e.id"
        class="fx-item"
        :class="{ open: openId === e.id, off: !e.enabled }"
      >
        <div class="fx-title" @click="toggleOpen(e)">
          <input
            type="checkbox"
            class="fx-check"
            v-model="e.enabled"
            @click.stop
            @change="refresh"
          />
          <span class="fx-name">{{ label(e.type) }}</span>
          <span class="fx-chevron">
            <svg
              viewBox="0 0 24 24"
              width="12"
              height="12"
              fill="none"
              stroke="currentColor"
              stroke-width="2.4"
              stroke-linecap="round"
              stroke-linejoin="round"
              :style="{ transform: openId === e.id ? 'rotate(180deg)' : 'rotate(0deg)' }"
            >
              <path d="M6 9l6 6 6-6" />
            </svg>
          </span>
          <span class="fx-actions" @click.stop>
            <button
              :title="sameTypeIdx(e, -1) < 0 ? moveTip : '上移'"
              :disabled="sameTypeIdx(e, -1) < 0"
              @click="move(e, -1)"
            >
              <svg
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M12 19V5M12 5l-6 6M12 5l6 6" />
              </svg>
            </button>
            <button
              :title="sameTypeIdx(e, 1) < 0 ? moveTip : '下移'"
              :disabled="sameTypeIdx(e, 1) < 0"
              @click="move(e, 1)"
            >
              <svg
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M12 5v14M12 19l-6-6M12 19l6-6" />
              </svg>
            </button>
            <button v-if="isEffectAllowed(kind, e.type)" title="复制" @click="dup(e)">
              <svg
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <rect x="9" y="9" width="11" height="11" rx="2" />
                <path d="M15 5H6a2 2 0 0 0-2 2v9" />
              </svg>
            </button>
            <button title="删除" class="fx-del" @click="del(e)"><Icon type="md-trash" /></button>
          </span>
        </div>
        <div v-if="openId === e.id" class="fx-body">
          <div
            v-if="
              hasColorRow(e.type) ||
              e.type === 'gloss' ||
              e.type === 'extrude3d' ||
              e.type === 'sparkle'
            "
            class="fx-row fx-color-row"
          >
            <span>颜色</span>
            <input type="color" v-model="e.color" @input="refresh" />
            <button
              v-if="
                hasGradBtn(e.type) ||
                e.type === 'gloss' ||
                e.type === 'extrude3d' ||
                e.type === 'sparkle'
              "
              class="fx-grad-btn"
              :class="{ on: e.gradient }"
              @click="toggleGrad(e)"
            >
              {{ e.gradient ? '渐变开' : '渐变' }}
            </button>
          </div>
          <div v-if="e.type === 'edgeFx'" class="fx-row fx-color-row">
            <span>碎片/粒子色</span>
            <label class="fx-inline" title="碎片与粒子自动带标题本身的颜色">
              <input
                type="checkbox"
                :checked="!e.color && !e.gradient"
                @change="setEdgeFollow(e, $event)"
              />
              跟随字色
            </label>
            <input
              type="color"
              :value="e.color || '#000000'"
              @input="
                e.color = $event.target.value;
                refresh();
              "
            />
            <button class="fx-grad-btn" :class="{ on: e.gradient }" @click="toggleGrad(e)">
              {{ e.gradient ? '渐变开' : '渐变' }}
            </button>
          </div>
          <div v-if="e.type === 'bevel'" class="fx-row fx-color-row">
            <span>高光</span>
            <input type="color" v-model="e.highlightColor" @input="refresh" />
            <span>阴影</span>
            <input type="color" v-model="e.shadowColor" @input="refresh" />
            <button
              v-if="hasGradBtn(e.type)"
              class="fx-grad-btn"
              :class="{ on: e.gradient }"
              @click="toggleGrad(e)"
            >
              {{ e.gradient ? '渐变开' : '渐变' }}
            </button>
          </div>
          <div v-if="e.type === 'patternOverlay'" class="fx-row fx-color-row">
            <span>纹理图</span>
            <input type="file" accept="image/*" @change="setPattern(e, $event)" />
            <span class="fx-pat-state">{{ e.pattern ? '已选' : '未选' }}</span>
            <button v-if="e.pattern" class="fx-mini" @click="clearPattern(e)">清除</button>
          </div>
          <div v-if="e.type === 'patternOverlay'" class="fx-row fx-pat-lib">
            <span>纹理库</span>
            <div class="fx-tex-grid">
              <button
                v-for="tp in TEXTURE_PRESETS"
                :key="tp.kind"
                class="fx-tex-cell"
                :class="{ on: e.textureKind === tp.kind }"
                :title="tp.name"
                @click="setTexture(e, tp.kind)"
              >
                <img
                  v-if="texThumb(tp.kind)"
                  :src="texThumb(tp.kind)"
                  :alt="tp.name"
                  loading="lazy"
                  @error="texThumbFailed[tp.kind] = true"
                />
                <span v-else class="fx-tex-fallback">{{ tp.name }}</span>
                <span class="fx-tex-name">{{ tp.name }}</span>
              </button>
            </div>
            <button class="fx-mini" @click="loadPatLib">从素材库选取</button>
            <span v-if="patLibMsg" class="fx-pat-state">{{ patLibMsg }}</span>
            <div v-if="patLib.length" class="fx-pat-grid">
              <img
                v-for="m in patLib"
                :key="m.id"
                :src="m.img"
                :title="m.name"
                @click="pickPatLib(e, m)"
              />
            </div>
          </div>
          <div v-if="e.gradient" class="fx-grad">
            <div
              class="grad-bar"
              :style="{ background: barCss(e) }"
              title="点击空白处添加色标，拖动色标调整位置"
              @click="addStopAt(e, $event)"
            >
              <span
                v-for="(st, si) in e.gradient.stops"
                :key="si"
                class="grad-stop"
                :class="{ on: selStopIdx(e) === si }"
                :style="{ left: stopPos(e, si) + '%', background: st }"
                @mousedown.stop="dragStop(e, si, $event)"
                @click.stop="selectStop(si)"
              ></span>
            </div>
            <div class="grad-row grad-selected">
              <span class="fx-lbl">色标 {{ selStopIdx(e) + 1 }}</span>
              <input
                type="color"
                :value="selStopColor(e)"
                title="选中色标颜色"
                @input="setStop(e, selStopIdx(e), $event)"
              />
              <input
                class="fx-slider"
                type="range"
                min="0"
                max="100"
                step="1"
                :value="selStopPct(e)"
                title="色标位置"
                @input="setStopPos(e, selStopIdx(e), Number($event.target.value))"
              />
              <b
                class="scrub"
                title="色标位置"
                @mousedown="
                  startScrub($event, (v) => setStopPos(e, selStopIdx(e), v), 0, 100, 1, '%')
                "
                @dblclick="editVal($event, (v) => setStopPos(e, selStopIdx(e), v), 0, 100)"
              >
                {{ selStopPct(e) }}%
              </b>
              <button
                class="grad-icon-btn"
                :disabled="e.gradient.stops.length <= 2"
                :title="e.gradient.stops.length <= 2 ? '至少保留 2 个色标' : '删除色标'"
                @click="removeStop(e, selStopIdx(e))"
              >
                <Icon type="md-trash" />
              </button>
            </div>
            <div class="grad-row">
              <span class="fx-lbl">类型</span>
              <div class="grad-seg">
                <button :class="{ on: gradMode(e) === 'linear' }" @click="setGradMode(e, 'linear')">
                  线性
                </button>
                <button :class="{ on: gradMode(e) === 'radial' }" @click="setGradMode(e, 'radial')">
                  径向
                </button>
              </div>
              <button
                class="grad-icon-btn grad-reverse"
                title="反向"
                aria-label="反向"
                @click="reverseGrad(e)"
              >
                <svg
                  viewBox="0 0 24 24"
                  width="14"
                  height="14"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M7 8h11M18 8l-3-3M18 8l-3 3M17 16H6M6 16l3-3M6 16l3 3" />
                </svg>
              </button>
            </div>
            <div v-if="gradMode(e) === 'linear'" class="grad-row">
              <span class="fx-lbl">角度</span>
              <input
                class="fx-slider"
                type="range"
                min="0"
                max="360"
                step="1"
                :value="gradAngle(e)"
                @input="setGradAngle(e, Number($event.target.value))"
              />
              <b
                class="scrub"
                title="角度"
                @mousedown="startScrub($event, (v) => applyGradAngle(e, v), 0, 360, 1, '°')"
                @dblclick="editVal($event, (v) => applyGradAngle(e, v), 0, 360)"
              >
                {{ gradAngle(e) }}°
              </b>
            </div>
            <div class="grad-row">
              <span class="fx-lbl">扩散</span>
              <input
                class="fx-slider"
                type="range"
                min="20"
                max="200"
                :value="Math.round((e.gradient.spread ?? 1) * 100)"
                @input="
                  e.gradient.spread = $event.target.value / 100;
                  refresh();
                "
              />
              <b
                class="scrub"
                title="扩散"
                @mousedown="
                  startScrub(
                    $event,
                    (v) => {
                      e.gradient.spread = v / 100;
                    },
                    20,
                    200,
                    1,
                    '%'
                  )
                "
                @dblclick="
                  editVal(
                    $event,
                    (v) => {
                      e.gradient.spread = v / 100;
                    },
                    20,
                    200
                  )
                "
              >
                {{ Math.round((e.gradient.spread ?? 1) * 100) }}%
              </b>
            </div>
            <div class="grad-presets">
              <div class="grad-presets-head">
                <span class="fx-lbl">预设</span>
                <button
                  class="grad-icon-btn grad-star"
                  :class="{ on: isCurFav(e) }"
                  :title="isCurFav(e) ? '取消收藏当前渐变' : '收藏当前渐变'"
                  aria-label="收藏渐变"
                  @click="toggleFav(e)"
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="14"
                    height="14"
                    :fill="isCurFav(e) ? 'currentColor' : 'none'"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linejoin="round"
                  >
                    <path
                      d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"
                    />
                  </svg>
                </button>
              </div>
              <div class="grad-preset-grid">
                <button
                  v-for="pr in GRADIENT_PRESETS"
                  :key="pr.name"
                  class="grad-preset"
                  :title="pr.name"
                  @click="applyGradPreset(e, pr)"
                >
                  <span class="grad-swatch" :style="{ background: gradCss(pr) }"></span>
                  <span class="grad-preset-name">{{ pr.name }}</span>
                </button>
                <button
                  v-for="(f, fi) in gradFavs"
                  :key="'fav' + fi"
                  class="grad-preset fav"
                  :title="'收藏：' + gradTitle(f) + '（点击应用，右键删除）'"
                  @click="applyFav(e, f)"
                  @contextmenu.prevent="delFav(fi)"
                >
                  <span class="grad-swatch" :style="{ background: gradCss(f) }"></span>
                  <span class="grad-preset-name">{{ gradLabel(f) }}</span>
                </button>
              </div>
              <div v-if="!gradFavs.length" class="grad-fav-hint">
                点星标收藏当前渐变；收藏后右键可删除
              </div>
            </div>
          </div>
          <div class="fx-params" :class="{ 'with-dir': hasDirFx(e.type) }">
            <span class="fx-lbl">不透明</span>
            <input
              class="fx-slider"
              type="range"
              min="0"
              max="100"
              :value="Math.round(e.opacity * 100)"
              @input="
                e.opacity = $event.target.value / 100;
                refresh();
              "
            />
            <b
              class="scrub"
              @mousedown="
                startScrub(
                  $event,
                  (v) => {
                    e.opacity = v / 100;
                  },
                  0,
                  100,
                  1,
                  '%'
                )
              "
              @dblclick="
                editVal(
                  $event,
                  (v) => {
                    e.opacity = v / 100;
                  },
                  0,
                  100
                )
              "
            >
              {{ Math.round(e.opacity * 100) }}%
            </b>
            <span v-if="hasDirFx(e.type)"></span>
            <template v-for="p in specFor(e.type)" :key="p.k">
              <span class="fx-lbl" :title="p.l">{{ p.l }}</span>
              <input
                class="fx-slider"
                type="range"
                :min="p.min"
                :max="p.max"
                :step="p.step"
                :value="dispVal(e, p)"
                @input="
                  setVal(e, p, $event.target.value);
                  refresh();
                "
              />
              <b
                class="scrub"
                :title="p.l"
                @mousedown="
                  startScrub(
                    $event,
                    (v) => {
                      setVal(e, p, v);
                    },
                    p.min,
                    p.max,
                    p.step,
                    p.u
                  )
                "
                @dblclick="
                  editVal(
                    $event,
                    (v) => {
                      setVal(e, p, v);
                    },
                    p.min,
                    p.max
                  )
                "
              >
                {{ dispVal(e, p) }}{{ p.u }}
              </b>
              <span v-if="hasDirFx(e.type)" class="fx-dial" :title="p.l">
                <span
                  v-if="p.dir"
                  class="fx-dial-in"
                  :style="{ transform: 'rotate(' + (e[p.k] || 0) + 'deg)' }"
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.6"
                  >
                    <circle cx="12" cy="12" r="8.5" />
                    <path d="M12 12 L19 12" stroke-width="2.2" stroke-linecap="round" />
                    <circle cx="12" cy="12" r="1.7" fill="currentColor" stroke="none" />
                  </svg>
                </span>
              </span>
            </template>
            <template v-if="e.type === 'stroke'">
              <span class="fx-lbl">位置</span>
              <select v-model="e.position" @change="refresh">
                <option value="outside">外</option>
                <option value="center">中</option>
                <option value="inside">内</option>
              </select>
            </template>
            <template v-if="e.type === 'satin'">
              <span class="fx-lbl">反相</span>
              <label class="fx-inline">
                <input type="checkbox" v-model="e.invert" @change="refresh" />
              </label>
              <span></span>
              <span v-if="hasDirFx(e.type)"></span>
            </template>
            <template v-if="e.type === 'edgeFx'">
              <span class="fx-lbl">模式</span>
              <select :value="e.mode" @change="setEdgeMode(e, $event)">
                <option value="break">破损·碎片飞散</option>
                <option value="dissolve">消散·粒子飘散</option>
                <option value="feibai">飞白·干笔</option>
              </select>
              <span v-if="hasDirFx(e.type)"></span>
            </template>
            <span class="fx-lbl">混合</span>
            <select :value="e.blendMode || 'source-over'" @change="setFxBlend(e, $event)">
              <option v-for="b in BLENDS" :key="b[0]" :value="b[0]">{{ b[1] }}</option>
            </select>
          </div>
        </div>
      </div>
      <div v-if="isText" class="fx-section-label">弯曲文字</div>
      <div v-if="isText" class="fx-row">
        <span>模式</span>
        <select :value="warp.mode" @change="setWarpMode">
          <option value="none">无</option>
          <option value="arc">弧形</option>
          <option value="wave">波浪</option>
          <option value="trapezoid">梯形</option>
        </select>
      </div>
      <div v-if="isText && warp.mode !== 'none'" class="fx-scrub-row">
        <span>弯曲度</span>
        <input
          class="fx-slider"
          type="range"
          min="-100"
          max="100"
          :value="warp.amount"
          @input="setWarpAmount($event.target.value)"
        />
        <b
          class="scrub"
          @mousedown="startScrub($event, (v) => setWarpAmount(v), -100, 100, 1, '')"
          @dblclick="editVal($event, (v) => setWarpAmount(v), -100, 100)"
        >
          {{ warp.amount }}
        </b>
      </div>
      <div v-if="isText" class="fx-template-row">
        <label v-if="titleTemplate" class="fx-template-follow" title="开启后换字自动套用模板样式">
          <span class="fx-template-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="14"
              height="14"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="4" />
              <path d="M8 8h8M12 8v8" />
            </svg>
          </span>
          <span>模板跟随</span>
          <span class="fx-switch">
            <input
              type="checkbox"
              :checked="templateEnabled"
              aria-label="模板跟随"
              @change="setTemplateEnabled"
            />
            <span class="fx-switch-track"><span class="fx-switch-thumb" /></span>
          </span>
        </label>
        <span v-else class="fx-template-title">标题模板</span>
        <span class="fx-template-grow"></span>
        <template v-if="titleTemplate">
          <span class="fx-template-count">已锁定 {{ templateLockCount }} 字</span>
          <button
            v-if="templateLockCount > 0"
            class="fx-mini fx-template-btn"
            @click="clearTemplateLocks"
          >
            清除锁定
          </button>
        </template>
        <button
          v-else
          class="fx-mini fx-template-btn"
          :disabled="!hasTemplateText"
          @click="makeTemplate"
        >
          <span class="fx-template-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="12"
              height="12"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <rect x="3" y="3" width="18" height="18" rx="4" />
              <path d="M8 8h8M12 8v8" />
            </svg>
          </span>
          <span>设为模板</span>
        </button>
      </div>
      <div v-if="isText && !titleTemplate && !hasTemplateText" class="fx-template-hint">
        输入文字后可设为模板
      </div>
      <div v-if="isText" class="fx-section-label">单字调整</div>
      <div v-if="isText" class="fx-char-row">
        <button
          v-for="item in visibleChars"
          :key="item.i"
          :class="{ on: charIdx === item.i }"
          @click="charIdx = item.i"
        >
          {{ item.ch }}
        </button>
      </div>
      <div v-if="isText && visibleChars.length" class="fx-row">
        <span>单字颜色</span>
        <input type="color" :value="charColor" @input="setCharColor($event.target.value)" />
        <button @click="resetChar">复位单字</button>
      </div>
      <div v-if="isText && visibleChars.length" class="fx-scrub-row">
        <span>单字大小</span>
        <input
          class="fx-slider"
          type="range"
          min="50"
          max="200"
          :value="charScale"
          @input="setCharScale($event.target.value)"
        />
        <b
          class="scrub"
          @mousedown="startScrub($event, (v) => setCharScale(v), 50, 200, 1, '%')"
          @dblclick="editVal($event, (v) => setCharScale(v), 50, 200)"
        >
          {{ charScale }}%
        </b>
      </div>
      <AdjustPanel v-if="caps.adjust && obj" :obj="obj" />
      <div v-if="addTypes.length" class="fx-section-label">添加效果</div>
      <div v-if="addTypes.length" class="fx-add">
        <button v-for="t in addTypes" :key="t[0]" :title="'添加' + t[1]" @click="add(t[0])">
          +{{ t[1] }}
        </button>
      </div>
      <div v-if="caps.builtinPresets" class="fx-section-label">内置特效预设</div>
      <div v-if="caps.builtinPresets" class="fx-add">
        <button v-for="pr in BUILTIN_PRESETS" :key="pr.name" @click="applyBuiltin(pr)">
          {{ pr.name }}
        </button>
      </div>
      <div v-if="caps.userPresets" class="fx-presets">
        <div class="fx-row">
          <span>特效预设</span>
          <button @click="savePreset">保存为特效预设</button>
        </div>
        <div v-if="!effectPresets.length" class="fx-preset-empty">暂无特效预设</div>
        <div v-for="pr in effectPresets" :key="pr.name" class="fx-preset-row">
          <button class="fx-preset-name" @click="applyPreset(pr)">{{ pr.name }}</button>
          <button title="删除特效预设" class="fx-del" @click="removePreset(pr)">
            <Icon type="md-trash" />
          </button>
        </div>
      </div>
    </div>
  </div>
  <!-- 保存特效预设：Modal 弹窗替代 window.prompt（语义不变：取消/空名不保存） -->
  <Modal
    v-model="presetModal"
    title="保存为特效预设"
    ok-text="保存"
    cancel-text="取消"
    @on-ok="confirmSavePreset"
  >
    <Input
      v-model="presetName"
      autofocus
      placeholder="请输入特效预设名称"
      @on-enter="enterSavePreset"
    />
  </Modal>
</template>
<script setup>
import { ref, computed, onMounted, onBeforeUnmount, inject } from 'vue';
import {
  FX_PRIO,
  ensureStack,
  newEffect,
  installEffectRenderer,
  setScaleEffects,
  isSvgObject,
  EDGE_FX_DEFAULTS,
  textureThumbSrc,
  setFxScrubbing,
} from './engine';
import {
  BLENDS,
  FX_SPEC,
  GRADIENT_PRESETS,
  dispVal,
  setVal,
  hasColorRow,
  hasGradBtn,
  hasDir,
} from './fxSpec.js';
import {
  gradFavs,
  addGradFav,
  removeGradFav,
  syncColors,
  gradCss,
  gradLabel,
  gradTitle,
} from './gradFavs.js';
import {
  loadEffectPresets,
  saveEffectPreset,
  deleteEffectPreset,
  applyStyle,
  deserializeFill,
} from './layerStyle.js';
import { BUILTIN_PRESETS, TEXTURE_PRESETS } from './textFx.js';
import { capsForKind, ensureElementKind, isEffectAllowed, kindLabel } from './elementType.js';
import AdjustPanel from './adjustPanel.vue';
import { fitPointText } from './pointText.js';
import {
  applyTitleTemplate,
  clearTitleTemplateLocks,
  getTitleTemplate,
  lockTitleTemplateChar,
  markTitleTemplateApplied,
  stampTitleTemplate,
  titleTemplateLockCount,
} from './titleTemplate.js';
// Docked in the right bar since 2026-12-23 (本地用户): static layout, the bar
// scrolls; floating drag mode kept only as a fallback (docked=false).
const props = defineProps({ docked: { type: Boolean, default: false } });
const canvasEditor = inject('canvasEditor');
const obj = ref(null);
const tick = ref(0);
const collapsed = ref(false);
const openId = ref(null);
const stopIdx = ref(0);
// Explicit mode switch applies 本地用户's per-mode starting values; colour,
// gradient, opacity, blend and seed the user chose are kept.
function setEdgeMode(e, ev) {
  e.mode = ev.target.value;
  Object.assign(e, EDGE_FX_DEFAULTS[e.mode] || {});
  refresh();
}
function toggleOpen(e) {
  openId.value = openId.value === e.id ? null : e.id;
  stopIdx.value = 0;
}
const pos = ref({ x: window.innerWidth - 640, y: 70 });
function startDrag(ev) {
  if (props.docked) return;
  const sx = ev.clientX - pos.value.x;
  const sy = ev.clientY - pos.value.y;
  const mv = (e) => {
    pos.value = { x: e.clientX - sx, y: e.clientY - sy };
  };
  const up = () => {
    window.removeEventListener('mousemove', mv);
    window.removeEventListener('mouseup', up);
  };
  window.addEventListener('mousemove', mv);
  window.addEventListener('mouseup', up);
}
const LOCAL_SPEC = {
  gloss: [
    { k: 'size', l: '高光高度', min: 5, max: 100, step: 1, u: '%' },
    { k: 'angle', l: '倾斜角', min: -60, max: 60, step: 1, u: '°', dir: true },
    { k: 'soft', l: '柔和', min: 0, max: 100, step: 1, u: '%' },
  ],
  edgeFx: [
    { k: 'amount', l: '强度', min: 0, max: 100, step: 1, u: '%' },
    { k: 'size', l: '颗粒', min: 1, max: 30, step: 1, u: '' },
    { k: 'spread', l: '扩散距离', min: 0, max: 220, step: 1, u: '' },
    { k: 'angle', l: '方向', min: 0, max: 360, step: 1, u: '°', dir: true },
    { k: 'seed', l: '种子', min: 1, max: 99, step: 1, u: '' },
  ],
  sparkle: [
    { k: 'amount', l: '密度', min: 0, max: 100, step: 1, u: '%' },
    { k: 'size', l: '星芒大小', min: 2, max: 60, step: 1, u: '' },
    { k: 'seed', l: '种子', min: 1, max: 99, step: 1, u: '' },
  ],
  extrude3d: [
    { k: 'length', l: '挤出深度', min: 0, max: 140, step: 1, u: '' },
    { k: 'angle', l: '挤出角度', min: 0, max: 360, step: 1, u: '°', dir: true },
    { k: 'fade', l: '侧面渐暗', min: 0, max: 1, step: 0.05, u: '' },
  ],
};
const specFor = (t) => LOCAL_SPEC[t] || FX_SPEC[t] || [];
const hasDirFx = (t) => hasDir(t) || t === 'gloss' || t === 'edgeFx' || t === 'extrude3d';
const types = [
  ['stroke', '描边'],
  ['dropShadow', '投影'],
  ['innerShadow', '内阴影'],
  ['outerGlow', '外发光'],
  ['backGlow', '外光线'],
  ['innerGlow', '内发光'],
  ['bevel', '浮雕/斜面'],
  ['gradientOverlay', '渐变叠加'],
  ['patternOverlay', '纹理叠加'],
  ['satin', '缎面'],
  ['longShadow', '长阴影/立体'],
  ['extrude3d', '3D挤出'],
  ['gloss', '高光层'],
  ['sparkle', '星光'],
  ['edgeFx', '破损/消散/飞白'],
];
const label = (t) => (types.find((x) => x[0] === t) || [])[1] || t;
const sortedStack = computed(() => {
  // Same table the engine sorts with: list order always matches paint order.
  return [...stack.value].sort((a, b) => (FX_PRIO[b.type] ?? 0) - (FX_PRIO[a.type] ?? 0));
});
const stack = computed(() => {
  void tick.value;
  return obj.value ? ensureStack(obj.value) : [];
});
const isSvg = computed(() => {
  void tick.value;
  return isSvgObject(obj.value);
});
function toggleScaleEffects(ev) {
  setScaleEffects(obj.value, ev.target.checked);
  refresh();
}
const fillOpacity = computed(() => Math.round((obj.value?.extension?.fillOpacity ?? 1) * 100));
const faceBrightness = computed(() => {
  void tick.value;
  const v = Number(obj.value?.extension?.faceBrightness);
  return Number.isFinite(v) && v ? Math.max(50, Math.min(300, Math.round(v))) : 100;
});
function setFaceBrightness(v) {
  if (!obj.value) return;
  obj.value.extension.faceBrightness = Math.max(50, Math.min(300, Number(v) || 100));
  obj.value.__fxCache = null;
  obj.value.dirty = true;
  refresh();
}
function setEdgeFollow(e, ev) {
  if (ev.target.checked) {
    e.color = '';
    e.gradient = null;
  } else if (!e.color) {
    e.color = '#000000';
  }
  refresh();
}
// Textures live in the autosave JSON (localStorage, 5MB): a 4K texture would
// make the whole autosave fail, so oversized images are shrunk to 512px.
const PAT_MAX_BYTES = 400 * 1024;
const PAT_MAX_EDGE = 512;
function setPattern(e, ev) {
  const f = ev.target.files && ev.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    const dataUrl = String(r.result || '');
    if (!dataUrl) return;
    const im = new Image();
    im.onload = () => {
      const long = Math.max(im.naturalWidth || 0, im.naturalHeight || 0);
      if (dataUrl.length <= PAT_MAX_BYTES && long <= PAT_MAX_EDGE) {
        e.pattern = dataUrl;
        refresh();
        return;
      }
      const k = Math.min(1, PAT_MAX_EDGE / (long || 1));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round((im.naturalWidth || 1) * k));
      c.height = Math.max(1, Math.round((im.naturalHeight || 1) * k));
      const cx = c.getContext('2d');
      cx.drawImage(im, 0, 0, c.width, c.height);
      e.pattern = c.toDataURL('image/png');
      refresh();
    };
    // Unreadable image: keep the raw dataURL, the engine degrades safely.
    im.onerror = () => {
      e.pattern = dataUrl;
      refresh();
    };
    im.src = dataUrl;
  };
  r.readAsDataURL(f);
}
const patLib = ref([]);
const patLibMsg = ref('');
// Texture-library thumbnails (本地用户 2026-12-23): real texture preview per
// kind; a failed load (local library down) drops the img and the cell
// falls back to a text block instead of error-looping.
const texThumbFailed = ref({});
function texThumb(kind) {
  if (texThumbFailed.value[kind]) return '';
  return textureThumbSrc(kind);
}
async function loadPatLib() {
  patLibMsg.value = '加载中…';
  try {
    const host = import.meta.env.APP_APIHOST;
    const r = await fetch(`${host}/api/materials?pagination[pageSize]=60`);
    const j = await r.json();
    const rows = (j && j.data) || [];
    patLib.value = rows
      .map((row) => {
        const a = row.attributes || row;
        const img = a.img || a.src || a.url || '';
        return {
          id: row.id,
          name: a.name || '',
          img: img.startsWith('http') || img.startsWith('data:') ? img : host + img,
        };
      })
      .filter((m) => m.img);
    patLibMsg.value = patLib.value.length ? '' : '素材库为空';
  } catch (err) {
    patLibMsg.value = '素材库加载失败';
  }
}
function pickPatLib(e, m) {
  const im = new Image();
  im.crossOrigin = 'anonymous';
  im.onload = () => {
    const long = Math.max(im.naturalWidth || 0, im.naturalHeight || 0);
    const k = Math.min(1, PAT_MAX_EDGE / (long || 1));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round((im.naturalWidth || 1) * k));
    c.height = Math.max(1, Math.round((im.naturalHeight || 1) * k));
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    try {
      e.pattern = c.toDataURL('image/png');
    } catch (err) {
      e.pattern = m.img;
    }
    refresh();
  };
  im.onerror = () => {
    e.pattern = m.img;
    refresh();
  };
  im.src = m.img;
}
function setTexture(e, kind) {
  e.textureKind = e.textureKind === kind ? '' : kind;
  if (e.textureKind) e.pattern = '';
  refresh();
}
function clearPattern(e) {
  e.pattern = '';
  e.textureKind = '';
  refresh();
}
function toggleGrad(e) {
  if (e.gradient) {
    e.gradient = null;
  } else if (e.type === 'bevel') {
    // Bevel's gradient runs highlight -> shadow instead of colour -> white.
    e.gradient = {
      dir: 'vertical',
      spread: 1,
      stops: [e.highlightColor || '#ffffff', e.shadowColor || '#000000'],
    };
  } else {
    e.gradient = { dir: 'vertical', spread: 1, stops: [e.color || '#000000', '#ffffff'] };
  }
  stopIdx.value = 0;
  refresh();
}
function selectStop(si) {
  stopIdx.value = si;
}
function clampStopIdx(g) {
  const n = g && Array.isArray(g.stops) ? g.stops.length : 0;
  const i = Math.round(Number(stopIdx.value) || 0);
  return Math.max(0, Math.min(n - 1, i));
}
function selStopIdx(e) {
  return clampStopIdx(e && e.gradient);
}
function ensurePositions(g) {
  if (!g || !Array.isArray(g.stops)) return [];
  const n = g.stops.length;
  if (!Array.isArray(g.positions)) {
    g.positions = g.stops.map((_, i) => (n > 1 ? i / (n - 1) : 0));
  } else {
    for (let i = 0; i < n; i++) {
      if (g.positions[i] === undefined || !Number.isFinite(Number(g.positions[i]))) {
        g.positions[i] = n > 1 ? i / (n - 1) : 0;
      }
    }
    if (g.positions.length > n) g.positions.length = n;
  }
  return g.positions;
}
function stopFrac(g, si) {
  const n = g.stops.length;
  const p = g.positions && g.positions[si];
  if (p !== undefined && Number.isFinite(Number(p))) return Math.max(0, Math.min(1, Number(p)));
  return n > 1 ? si / (n - 1) : 0;
}
function stopPos(e, si) {
  return stopFrac(e.gradient, si) * 100;
}
function selStopPct(e) {
  const i = selStopIdx(e);
  return Math.round(stopFrac(e.gradient, i) * 1000) / 10;
}
function selStopColor(e) {
  const i = selStopIdx(e);
  return e.gradient.stops[i] || '#000000';
}
function setStop(e, si, ev) {
  if (!e.gradient || !e.gradient.stops || e.gradient.stops[si] === undefined) return;
  e.gradient.stops[si] = ev.target.value;
  refresh();
}
function setStopPos(e, si, pct) {
  const g = e && e.gradient;
  if (!g || !Array.isArray(g.stops) || !g.stops.length) return;
  const i = Math.max(0, Math.min(g.stops.length - 1, Number(si) || 0));
  const positions = ensurePositions(g);
  positions[i] = Math.max(0, Math.min(1, Number(pct) / 100));
  refresh();
}
function removeStop(e, si) {
  const g = e && e.gradient;
  if (!g || !Array.isArray(g.stops) || g.stops.length <= 2) return;
  const i = Math.max(0, Math.min(g.stops.length - 1, Number(si) || 0));
  const positions = Array.isArray(g.positions) ? ensurePositions(g) : null;
  g.stops.splice(i, 1);
  if (positions) positions.splice(i, 1);
  stopIdx.value = Math.max(0, Math.min(g.stops.length - 1, i > 0 ? i - 1 : 0));
  refresh();
}
function gradMode(e) {
  const g = e && e.gradient;
  if (!g) return 'linear';
  return g.dir === 'radial' && !g.angle ? 'radial' : 'linear';
}
function gradAngle(e) {
  const g = e && e.gradient;
  if (!g) return 180;
  if (g.angle) return Math.round((((Number(g.angle) % 360) + 360) % 360) * 10) / 10;
  return g.dir === 'horizontal' ? 90 : 180;
}
function applyGradAngle(e, v) {
  const g = e && e.gradient;
  if (!g) return;
  const cur = gradAngle(e);
  const val = Math.max(0, Math.min(360, Number(v) || 0));
  // Old data without angle keeps its legacy dir branch until the value moves.
  if (!g.angle && val === cur) return;
  g.dir = 'vertical';
  g.angle = val === 0 ? 360 : val;
}
function setGradAngle(e, v) {
  applyGradAngle(e, v);
  refresh();
}
function setGradMode(e, mode) {
  const g = e && e.gradient;
  if (!g) return;
  if (mode === 'radial') {
    if (gradMode(e) === 'radial') return;
    g.dir = 'radial';
    g.angle = 0;
  } else {
    if (gradMode(e) === 'linear') return;
    g.dir = 'vertical';
    g.angle = 0;
  }
  refresh();
}
function reverseGrad(e) {
  const g = e && e.gradient;
  if (!g || !Array.isArray(g.stops)) return;
  const prev = selStopIdx(e);
  const n = g.stops.length;
  g.stops = [...g.stops].reverse();
  if (Array.isArray(g.positions)) g.positions = g.positions.map((p) => 1 - p).reverse();
  stopIdx.value = Math.max(0, Math.min(n - 1, n - 1 - prev));
  refresh();
}
function parseHexColor(c) {
  if (typeof c !== 'string') return null;
  const m = c.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3)
    h = h
      .split('')
      .map((x) => x + x)
      .join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function sampleGradColor(g, pos) {
  const stops = g && Array.isArray(g.stops) ? g.stops : [];
  if (!stops.length) return '#ffffff';
  const pts = stops.map((st, i) => ({ st, p: stopFrac(g, i) })).sort((a, b) => a.p - b.p);
  if (pos <= pts[0].p) return pts[0].st;
  if (pos >= pts[pts.length - 1].p) return pts[pts.length - 1].st;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (pos < a.p || pos > b.p) continue;
    if (a.p === b.p) return b.st;
    const t = (pos - a.p) / (b.p - a.p);
    const ca = parseHexColor(a.st);
    const cb = parseHexColor(b.st);
    if (!ca || !cb) return t < 0.5 ? a.st : b.st;
    const mix = ca.map((v, k) => Math.round(v + (cb[k] - v) * t));
    return '#' + mix.map((v) => v.toString(16).padStart(2, '0')).join('');
  }
  return pts[pts.length - 1].st;
}
let suppressBarClick = false;
function addStopAt(e, ev) {
  if (suppressBarClick) {
    suppressBarClick = false;
    return;
  }
  const g = e && e.gradient;
  if (!g || !Array.isArray(g.stops)) return;
  const bar = ev.currentTarget;
  if (!bar || !bar.getBoundingClientRect) return;
  const rect = bar.getBoundingClientRect();
  if (!(rect.width > 0)) return;
  const pos = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
  const positions = ensurePositions(g);
  const color = sampleGradColor(g, pos);
  let at = g.stops.length;
  for (let i = 0; i < g.stops.length; i++) {
    if (pos < positions[i]) {
      at = i;
      break;
    }
  }
  g.stops.splice(at, 0, color);
  positions.splice(at, 0, pos);
  stopIdx.value = at;
  refresh();
}
function dragStop(e, si, ev) {
  ev.preventDefault();
  stopIdx.value = si;
  const g = e && e.gradient;
  if (!g || !Array.isArray(g.stops)) return;
  const bar = ev.currentTarget.parentElement;
  const rect = bar.getBoundingClientRect();
  const positions = ensurePositions(g);
  const mv = (m) => {
    positions[si] = Math.max(0, Math.min(1, (m.clientX - rect.left) / rect.width));
    refresh();
  };
  const up = () => {
    window.removeEventListener('mousemove', mv);
    window.removeEventListener('mouseup', up);
    suppressBarClick = true;
    setTimeout(() => {
      suppressBarClick = false;
    }, 0);
  };
  window.addEventListener('mousemove', mv);
  window.addEventListener('mouseup', up);
}
function barCss(e) {
  const g = e.gradient;
  const sorted = g.stops
    .map((st, i) => ({ st, p: stopFrac(g, i) }))
    .sort((a, b) => a.p - b.p)
    .map((x) => `${x.st} ${x.p * 100}%`);
  return 'linear-gradient(90deg,' + sorted.join(',') + ')';
}
function gradEq(a, b) {
  if (!a || !b) return false;
  return (
    a.dir === b.dir &&
    Number(a.angle || 0) === Number(b.angle || 0) &&
    Number(a.spread ?? 1) === Number(b.spread ?? 1) &&
    JSON.stringify(a.stops || []) === JSON.stringify(b.stops || []) &&
    JSON.stringify(a.positions || null) === JSON.stringify(b.positions || null)
  );
}
function favIndex(e) {
  const g = e && e.gradient;
  if (!g) return -1;
  return gradFavs.value.findIndex((f) => gradEq(f, g));
}
function isCurFav(e) {
  return favIndex(e) >= 0;
}
function toggleFav(e) {
  const i = favIndex(e);
  if (i >= 0) {
    removeGradFav(i);
    return;
  }
  if (e && e.gradient) addGradFav(JSON.parse(JSON.stringify(e.gradient)));
}
function applyFav(e, f) {
  e.gradient = JSON.parse(JSON.stringify(f));
  stopIdx.value = 0;
  refresh();
}
function applyGradPreset(e, pr) {
  const g = { dir: pr.dir, spread: pr.spread ?? 1, stops: [...pr.stops] };
  if (pr.angle !== undefined) g.angle = pr.angle;
  e.gradient = g;
  stopIdx.value = 0;
  refresh();
}
function delFav(fi) {
  removeGradFav(fi);
}
const effectPresets = ref(loadEffectPresets());
const presetModal = ref(false);
const presetName = ref('我的特效');
function savePreset() {
  presetName.value = '我的特效';
  presetModal.value = true;
}
function confirmSavePreset() {
  presetModal.value = false;
  const name = presetName.value;
  if (!name) return;
  effectPresets.value = saveEffectPreset(name, obj.value);
}
function enterSavePreset() {
  presetModal.value = false;
  confirmSavePreset();
}
function applyPreset(pr) {
  if (applyStyle(obj.value, pr.style)) refresh();
}
function applyBuiltin(pr) {
  if (!obj.value) return;
  obj.value.fill = deserializeFill(JSON.parse(JSON.stringify(pr.fill)));
  if (
    applyStyle(obj.value, {
      effectStack: pr.effectStack,
      fillOpacity: obj.value.extension.fillOpacity ?? 1,
      globalCompositeOperation: obj.value.globalCompositeOperation || 'source-over',
    })
  )
    refresh();
}
// Element kind (elementType.js): decides addable effects and which
// entrances show. Existing stack entries are never filtered out of the
// list above, whatever their type.
const kind = computed(() => {
  void tick.value;
  return obj.value ? ensureElementKind(obj.value) : null;
});
const caps = computed(
  () =>
    capsForKind(kind.value) || {
      builtinPresets: false,
      warp: false,
      charAdjust: false,
      faceBrightness: false,
      fillOpacity: false,
      blend: false,
      userPresets: false,
      filters: false,
      adjust: false,
      mask: false,
      clip: false,
    }
);
const kindLabelText = computed(() => kindLabel(kind.value));
// Warp/char follow the object type: editable text keeps
// them even when re-added from the title library (stamped 'title');
// glyph-image title presets have no text entrances (本地用户 2026-12-23).
const isText = computed(() => {
  void tick.value;
  return !!obj.value && ['textbox', 'i-text', 'text'].includes(obj.value.type);
});
const addTypes = computed(() => types.filter((t) => isEffectAllowed(kind.value, t[0])));
// Layer-property rows follow the kind, but a non-default value left by
// an older version stays visible so it can be reset, never stranded.
const showFillOpacity = computed(() => caps.value.fillOpacity || fillOpacity.value !== 100);
const showFaceBrightness = computed(
  () => caps.value.faceBrightness || faceBrightness.value !== 100
);
const showBlend = computed(
  () =>
    caps.value.blend ||
    !!(
      obj.value &&
      obj.value.globalCompositeOperation &&
      obj.value.globalCompositeOperation !== 'source-over'
    )
);
const showScaleEffects = computed(() => addTypes.value.length > 0 || stack.value.length > 0);
const warp = computed(() => {
  void tick.value;
  const w = (obj.value && obj.value.extension && obj.value.extension.textWarp) || {};
  return { mode: w.mode || 'none', amount: w.amount ?? 40 };
});
function setWarpMode(ev) {
  obj.value.extension.textWarp = { mode: ev.target.value, amount: warp.value.amount || 40 };
  obj.value.__fxCache = null;
  refresh();
}
function setWarpAmount(v) {
  obj.value.extension.textWarp = { mode: warp.value.mode, amount: Number(v) || 0 };
  obj.value.__fxCache = null;
  refresh();
}
const titleTemplate = computed(() => {
  void tick.value;
  return obj.value ? getTitleTemplate(obj.value) : null;
});
const templateEnabled = computed(() => {
  void tick.value;
  return titleTemplate.value ? titleTemplate.value.enabled !== false : false;
});
const templateLockCount = computed(() => {
  void tick.value;
  return obj.value ? titleTemplateLockCount(obj.value) : 0;
});
const hasTemplateText = computed(() => {
  void tick.value;
  return !!(obj.value && typeof obj.value.text === 'string' && obj.value.text !== '');
});
function applyTitleTemplateToObject(o) {
  if (!applyTitleTemplate(o)) return false;
  markTitleTemplateApplied(o);
  if (o.initDimensions) o.initDimensions();
  fitPointText(o);
  o.setCoords();
  return true;
}
function setTemplateEnabled(ev) {
  const o = obj.value;
  const t = titleTemplate.value;
  if (!o || !t) return;
  t.enabled = !!ev.target.checked;
  if (t.enabled) applyTitleTemplateToObject(o);
  refresh();
}
function makeTemplate() {
  const o = obj.value;
  if (!o || !hasTemplateText.value) return;
  if (!stampTitleTemplate(o)) return;
  applyTitleTemplateToObject(o);
  refresh();
}
function clearTemplateLocks() {
  const o = obj.value;
  if (!o) return;
  if (!clearTitleTemplateLocks(o)) return;
  if (titleTemplate.value && titleTemplate.value.enabled !== false) {
    applyTitleTemplateToObject(o);
  }
  refresh();
}
const charIdx = ref(0);
// Grapheme clusters, matching fabric's style indexing. Counting UTF-16
// units (String.length) or code points instead shifted the mapping after
// astral chars (emoji / rare CJK) once a newline followed: the style was
// written past the end of the line and no char changed (Q7, 2026-12-24).
const graphemeSeg =
  typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;
const graphemes = (s) => {
  const str = String(s || '');
  return graphemeSeg ? [...graphemeSeg.segment(str)].map((x) => x.segment) : [...str];
};
const chars = computed(() => {
  void tick.value;
  return isText.value ? graphemes(String(obj.value.text || '').replace(/\n/g, '')) : [];
});
// Blank graphemes (space / full-width space / tab) get no button
// (本地用户 2026-12-24) but keep their internal index, so visible buttons
// still map to the exact fabric styles position (Q7 alignment).
const isBlankChar = (ch) => /^[\s\u200b\ufeff]$/.test(ch);
const visibleChars = computed(() =>
  chars.value.map((ch, i) => ({ ch, i })).filter((item) => !isBlankChar(item.ch))
);
// Selection must never sit on a hidden blank: fall back to the first
// visible char, or -1 (no selection) for an all-blank title.
function ensureCharVisible() {
  const list = chars.value;
  if (charIdx.value >= 0 && charIdx.value < list.length && !isBlankChar(list[charIdx.value])) {
    return;
  }
  const first = list.findIndex((ch) => !isBlankChar(ch));
  charIdx.value = first;
}
function charPos() {
  // Map flat char index to fabric styles[line][char], skipping newlines.
  // Line lengths are grapheme counts, same unit as the flat index.
  const lines = String(obj.value.text || '').split('\n');
  const counts = lines.map((l) => graphemes(l).length);
  const total = counts.reduce((a, b) => a + b, 0);
  let n = Math.max(0, Math.min(charIdx.value, Math.max(0, total - 1)));
  for (let l = 0; l < lines.length; l++) {
    if (n < counts[l]) return [l, n];
    n -= counts[l];
  }
  return [lines.length - 1, Math.max(0, counts[lines.length - 1] - 1)];
}
function charStyle() {
  const [l, c] = charPos();
  return (obj.value.styles && obj.value.styles[l] && obj.value.styles[l][c]) || {};
}
const charColor = computed(() => {
  void tick.value;
  const f = charStyle().fill;
  return typeof f === 'string' && /^#[0-9a-f]{6}$/i.test(f) ? f : '#ff2a2a';
});
const charScale = computed(() => {
  void tick.value;
  const fs = charStyle().fontSize;
  return fs && obj.value.fontSize ? Math.round((fs / obj.value.fontSize) * 100) : 100;
});
function setChar(patch) {
  if (charIdx.value < 0) return;
  const o = obj.value;
  const [l, c] = charPos();
  o.styles = o.styles || {};
  o.styles[l] = o.styles[l] || {};
  o.styles[l][c] = { ...(o.styles[l][c] || {}), ...patch };
  lockTitleTemplateChar(o, l, c);
  if (o.initDimensions) o.initDimensions();
  // Per-char size changes the content width: point titles refit.
  fitPointText(o);
  o.setCoords();
  o.__fxCache = null;
  o.dirty = true;
  refresh();
}
function setCharColor(v) {
  setChar({ fill: v });
}
function setCharScale(v) {
  setChar({ fontSize: Math.round(((obj.value.fontSize || 40) * Number(v)) / 100) });
}
function resetChar() {
  if (charIdx.value < 0) return;
  const o = obj.value;
  const [l, c] = charPos();
  const line = o.styles && o.styles[l];
  const hadStyle = !!line && Object.prototype.hasOwnProperty.call(line, c);
  if (hadStyle) {
    delete line[c];
    lockTitleTemplateChar(o, l, c);
  }
  if (o.initDimensions) o.initDimensions();
  fitPointText(o);
  o.setCoords();
  o.__fxCache = null;
  o.dirty = true;
  refresh();
}
function removePreset(pr) {
  effectPresets.value = deleteEffectPreset(pr.name);
}
// History debounce: a slider drag fires refresh() dozens of times, so the
// snapshot is only taken once the value has settled (Q3).
let saveTimer = null;
function queueSave() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!canvasEditor?.canvas) return;
    if (typeof canvasEditor.saveState === 'function') canvasEditor.saveState();
  }, 300);
}
function refresh(save = true) {
  if (!canvasEditor?.canvas) return;
  syncColors();
  tick.value++;
  canvasEditor.canvas.requestRenderAll();
  if (save) queueSave();
}
function sync() {
  const o = canvasEditor.canvas.getActiveObject() || null;
  // A stale char index from the previous object silently edited the first
  // char of a shorter title (no button highlighted). Reset on switch (Q7).
  const switched = o !== obj.value;
  if (switched) {
    charIdx.value = 0;
    stopIdx.value = 0;
  }
  // Workspace/guides are infrastructure: showing the panel for them (and
  // grafting an effect stack on) breaks the checkerboard/clip region.
  obj.value = o && o.id !== 'workspace' && o.type !== 'GuideLine' && !o.isGuideLine ? o : null;
  if (obj.value) {
    // Template reads obj.extension.* directly; a plain shape without an
    // extension crashed the panel render. ensureStack is what stack does.
    ensureStack(obj.value);
    installEffectRenderer(obj.value);
    // Leading blanks are hidden: land on the first visible char.
    if (switched) ensureCharVisible();
  }
  // Switching objects must not leave a row expanded that no longer exists.
  if (openId.value && !stack.value.some((x) => x.id === openId.value)) openId.value = null;
  refresh(false);
}
function add(t) {
  if (!isEffectAllowed(kind.value, t)) return;
  const ne = newEffect(t);
  ensureStack(obj.value).push(ne);
  openId.value = ne.id;
  refresh();
}
const moveTip = '叠放顺序由效果类型决定（仅同类型内可调）';
function del(e) {
  const i = stack.value.findIndex((x) => x.id === e.id);
  if (i >= 0) stack.value.splice(i, 1);
  if (openId.value === e.id) openId.value = null;
  refresh();
}
function dup(e) {
  if (!isEffectAllowed(kind.value, e.type)) return;
  const i = stack.value.findIndex((x) => x.id === e.id);
  if (i < 0) return;
  const c = JSON.parse(JSON.stringify(e));
  c.id = 'fx' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
  stack.value.splice(i + 1, 0, c);
  refresh();
}
// Stacking across types is locked by FX_PRIO, so a swap only ever trades with
// the nearest neighbour of the same type; the buttons disable otherwise.
function sameTypeIdx(e, dir) {
  const arr = stack.value;
  const i = arr.findIndex((x) => x.id === e.id);
  if (i < 0) return -1;
  for (let j = i + dir; j >= 0 && j < arr.length; j += dir) if (arr[j].type === e.type) return j;
  return -1;
}
function move(e, dir) {
  const i = stack.value.findIndex((x) => x.id === e.id);
  const j = sameTypeIdx(e, dir);
  if (i < 0 || j < 0) return;
  [stack.value[i], stack.value[j]] = [stack.value[j], stack.value[i]];
  refresh();
}
function setBlend(ev) {
  obj.value.globalCompositeOperation = ev.target.value;
  refresh();
}
function setFxBlend(e, ev) {
  e.blendMode = ev.target.value;
  refresh();
}

function startScrub(ev, setter, min, max, step, unit) {
  ev.preventDefault();
  // Drag-low / release-high: 0.5x preview bucket while scrubbing.
  if (obj.value) setFxScrubbing(obj.value, true);
  // Absolute scrub mapping (phase2 Q5): % 0.25/px (4px=1%), px/degree
  // 0.333/px (3px=1), unitless ratio (bevel depth) 0.02/px, other
  // unitless -100..100 values 0.25/px; Shift = 0.1x fine adjust.
  const rate =
    unit === '%' ? 0.25 : unit === 'px' || unit === '°' ? 0.333 : step <= 0.1 ? 0.02 : 0.25;
  let val = parseFloat(ev.target.textContent) || 0;
  let lastX = ev.clientX;
  let pending = 0;
  // rAF-coalesce mousemove (opt-I1): deltas accumulate into `pending`
  // (Shift factor applied per event, so toggling Shift mid-drag never
  // jumps) and are consumed once per frame; the accumulator is clamped
  // so reversing out of a limit responds immediately. Mouseup flushes
  // synchronously so the end state is exact.
  let raf = 0;
  const flush = () => {
    if (!pending) return;
    val = Math.min(max, Math.max(min, val + pending));
    pending = 0;
    setter(Math.round(val * 10) / 10);
    refresh();
  };
  const mv = (e) => {
    pending += (e.clientX - lastX) * rate * (e.shiftKey ? 0.1 : 1);
    lastX = e.clientX;
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      flush();
    });
  };
  const up = (e) => {
    window.removeEventListener('mousemove', mv);
    window.removeEventListener('mouseup', up);
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    pending += (e.clientX - lastX) * rate * (e.shiftKey ? 0.1 : 1);
    if (obj.value) setFxScrubbing(obj.value, false);
    flush();
  };
  window.addEventListener('mousemove', mv);
  window.addEventListener('mouseup', up);
}
function editVal(ev, setter, min, max) {
  const cur = parseFloat(ev.target.textContent) || 0;
  const input = document.createElement('input');
  input.value = cur;
  input.style.width = '56px';
  ev.target.style.display = 'none';
  ev.target.parentElement.insertBefore(input, ev.target.nextSibling);
  input.focus();
  input.select();
  const commit = () => {
    const v = Math.min(max, Math.max(min, parseFloat(input.value) || cur));
    setter(v);
    input.remove();
    ev.target.style.display = '';
    refresh();
  };
  input.addEventListener('blur', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
  });
}
// Canvas-side text edits (double-click typing, undo) change the char
// list without a selection event; without this the buttons kept showing
// the old text and indices landed on the wrong char (Q7).
function onTextChanged() {
  tick.value++;
  if (charIdx.value >= chars.value.length) charIdx.value = Math.max(0, chars.value.length - 1);
  // The selected char may have become (or clamped onto) a hidden blank.
  ensureCharVisible();
}
onMounted(() => {
  sync();
  canvasEditor.canvas.on('selection:created', sync);
  canvasEditor.canvas.on('selection:updated', sync);
  canvasEditor.canvas.on('selection:cleared', sync);
  canvasEditor.canvas.on('object:modified', onTextChanged);
  canvasEditor.canvas.on('text:changed', onTextChanged);
});
onBeforeUnmount(() => {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  canvasEditor.canvas.off('selection:created', sync);
  canvasEditor.canvas.off('selection:updated', sync);
  canvasEditor.canvas.off('selection:cleared', sync);
  canvasEditor.canvas.off('object:modified', onTextChanged);
  canvasEditor.canvas.off('text:changed', onTextChanged);
});
</script>
<style scoped lang="less">
.fx-panel {
  position: fixed;
  width: 300px;
  max-height: 82vh;
  overflow: auto;
  background: @kt-panel;
  color: @kt-text;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  padding: 0;
  z-index: 999;
  font-size: @kt-fs-label;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
}
.fx-panel.docked {
  position: static;
  width: 100%;
  max-height: none;
  overflow: visible;
  border: none;
  border-radius: 0;
  box-shadow: none;
  background: @kt-panel;
  .fx-head {
    cursor: default;
    border-radius: 0;
  }
}
.fx-head {
  height: @kt-panel-head-h;
  box-sizing: border-box;
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: @kt-surface;
  color: @kt-text;
  font-size: @kt-fs-head;
  font-weight: @kt-fw-head;
  padding: @kt-s2 @kt-s3;
  cursor: move;
  border-bottom: 1px solid @kt-line;
}
.fx-kind {
  margin-left: 8px;
  padding: @kt-s1 @kt-s2;
  border-radius: @kt-r-badge;
  background: @kt-blue;
  color: @kt-text;
  font-size: @kt-fs-aux;
  font-weight: @kt-fw-head;
}
.fx-scrub-row,
.fx-row {
  display: flex;
  align-items: center;
  gap: @kt-s2;
  padding: @kt-s2 @kt-s3;
  color: @kt-muted;
}
.fx-item {
  border-bottom: 1px solid @kt-line;
}
.fx-title {
  display: flex;
  align-items: center;
  gap: @kt-s2;
  padding: @kt-s2 @kt-s3;
  cursor: pointer;
  user-select: none;
}
.fx-title:hover {
  background: @kt-hover-bg;
}
.fx-item.open .fx-title {
  background: @kt-surface;
}
.fx-item.off .fx-name {
  color: @kt-muted;
}
.fx-check {
  width: 14px;
  height: 14px;
  accent-color: @kt-blue;
  cursor: pointer;
  flex: none;
}
.fx-name {
  font-size: @kt-fs-label;
  color: @kt-text;
}
.fx-chevron {
  color: @kt-muted;
  font-size: @kt-fs-aux;
}
.fx-actions {
  margin-left: auto;
  display: flex;
  gap: @kt-s1;
  opacity: 0;
  transition: opacity @kt-transition;
}
.fx-title:hover .fx-actions,
.fx-item.open .fx-actions {
  opacity: 1;
}
.fx-actions button {
  width: 24px;
  height: 22px;
  padding: 0;
  background: transparent;
  border: 0;
  color: @kt-muted;
  border-radius: @kt-r-ctl;
  cursor: pointer;
}
.fx-actions button:hover {
  background: @kt-line;
  color: @kt-text;
}
.fx-del {
  color: @kt-danger !important;
}
.fx-del:hover {
  background: @kt-danger !important;
  color: @kt-canvas !important;
}
.fx-body {
  margin-left: @kt-s4;
  padding: @kt-s2 @kt-s3;
  background: @kt-surface;
}
.fx-params {
  display: grid;
  grid-template-columns: 58px 1fr 50px;
  align-items: center;
  gap: @kt-s2;
  color: @kt-muted;
  padding: @kt-s1 @kt-s2;
}
.fx-params select {
  grid-column: 2/4;
  min-width: 0;
}
.fx-params.with-dir {
  grid-template-columns: 54px 1fr 46px 20px;
}
.fx-params.with-dir select {
  grid-column: 2/5;
}
.fx-lbl {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.fx-dial {
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: @kt-blue;
  flex: none;
}
.fx-dial-in {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transform-origin: 50% 50%;
}
.fx-pat-state {
  color: @kt-blue;
  font-size: @kt-fs-aux;
  flex: none;
}
.fx-mini {
  padding: @kt-s1 @kt-s2;
  font-size: @kt-fs-aux;
}
.fx-inline {
  display: inline-flex;
  align-items: center;
  cursor: pointer;
}
.fx-color-row {
  flex-wrap: wrap;
  row-gap: @kt-s2;
}
.fx-pat-grid {
  display: flex;
  flex-wrap: wrap;
  gap: @kt-s1;
  margin-top: 4px;
}
.fx-pat-grid img {
  width: 40px;
  height: 40px;
  object-fit: cover;
  border-radius: @kt-r-ctl;
  cursor: pointer;
  border: 1px solid @kt-line;
}
.fx-pat-grid img:hover {
  border-color: @kt-num;
}
.fx-pat-lib {
  flex-wrap: wrap;
  row-gap: @kt-s2;
}
.fx-tex-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: @kt-grid-gap;
  width: 100%;
  box-sizing: border-box;
}
.fx-tex-cell {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: @kt-s1;
  padding: @kt-s1 @kt-s2;
  background: @kt-canvas;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  cursor: pointer;
  color: @kt-muted;
}
.fx-tex-cell:hover {
  border-color: @kt-blue;
}
.fx-tex-cell.on {
  border-color: @kt-num;
  color: @kt-num;
  box-shadow: 0 0 0 1px @kt-num inset;
}
.fx-tex-cell img {
  width: 100%;
  aspect-ratio: 1 / 1;
  height: auto;
  object-fit: cover;
  border-radius: @kt-r-ctl;
  display: block;
}
.fx-tex-fallback {
  width: 100%;
  aspect-ratio: 1 / 1;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  font-size: @kt-fs-aux;
  line-height: 1.3;
  background: @kt-surface;
  border-radius: @kt-r-ctl;
  padding: @kt-s1 @kt-s2;
  box-sizing: border-box;
}
.fx-tex-name {
  font-size: @kt-fs-aux;
  line-height: 1.2;
  white-space: nowrap;
}
.fx-color-row input[type='file'] {
  max-width: 128px;
  font-size: @kt-fs-aux;
  color: @kt-muted;
}
.fx-chevron {
  display: inline-flex;
  align-items: center;
}
.grad-row {
  display: flex;
  align-items: center;
  gap: @kt-s2;
  padding: @kt-s1 0;
}
.grad-row .fx-slider {
  flex: 1;
  min-width: 24px;
}
.grad-row .fx-lbl {
  flex: none;
  min-width: 40px;
}
.grad-selected {
  gap: @kt-s1;
}
.grad-selected .fx-lbl {
  min-width: 0;
  color: @kt-text;
}
.grad-selected .scrub {
  min-width: 40px;
}
.grad-selected input[type='color'] {
  flex: none;
}
.grad-icon-btn {
  width: 24px;
  height: 22px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  background: @kt-line;
  color: @kt-muted;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  cursor: pointer;
}
.grad-icon-btn:hover:not(:disabled) {
  background: @kt-hover-bg;
  color: @kt-text;
}
.grad-icon-btn.on {
  color: @kt-num;
  border-color: @kt-num;
}
.grad-seg {
  display: inline-flex;
  flex: 1;
  min-width: 0;
}
.grad-seg button {
  flex: 1;
  padding: @kt-s1 @kt-s2;
  background: @kt-line;
  color: @kt-muted;
  border: 1px solid @kt-line;
  border-radius: 0;
}
.grad-seg button:first-child {
  border-radius: @kt-r-ctl 0 0 @kt-r-ctl;
}
.grad-seg button:last-child {
  border-radius: 0 @kt-r-ctl @kt-r-ctl 0;
  border-left: 0;
}
.grad-seg button.on {
  background: @kt-blue;
  border-color: @kt-blue;
  color: @kt-text;
}
button:disabled {
  opacity: @kt-disabled-opacity;
  cursor: default;
}
.fx-actions button:disabled:hover {
  background: transparent;
  color: @kt-muted;
}
.fx-slider {
  -webkit-appearance: none;
  appearance: none;
  width: 100%;
  min-width: 0;
  height: 2px;
  background: @kt-blue;
  border-radius: 1px;
  outline: none;
  cursor: pointer;
}
.fx-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: @kt-muted;
  border: 1px solid @kt-muted;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
}
.fx-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  background: @kt-muted;
  border: 1px solid @kt-muted;
}
.scrub {
  color: @kt-num;
  background: @kt-line;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  cursor: ew-resize;
  user-select: none;
  padding: @kt-s1 @kt-s2;
  text-align: right;
  font-variant-numeric: tabular-nums;
  min-width: 44px;
}
button {
  background: @kt-line;
  color: @kt-text;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  cursor: pointer;
  padding: @kt-s1 @kt-s2;
}
button:hover {
  background: @kt-hover-bg;
  color: @kt-text;
}
button:active:not(:disabled) {
  transform: translateY(1px);
}
button:disabled {
  opacity: @kt-disabled-opacity;
  cursor: not-allowed;
}
button:focus-visible,
select:focus-visible {
  outline: none;
  box-shadow: @kt-focus-ring;
}
.scrub:hover {
  background: @kt-hover-bg;
  border-color: @kt-muted;
}
.fx-grad-btn.on {
  background: @kt-blue;
  color: @kt-text;
  border-color: @kt-blue;
}
select {
  background: @kt-line;
  color: @kt-text;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  padding: @kt-s1 @kt-s2;
}
input[type='color'] {
  width: 36px;
  height: 22px;
  padding: 0;
  border: 1px solid @kt-line;
  background: none;
  cursor: pointer;
}
.fx-grad {
  padding: @kt-s2 @kt-s3;
  border-top: 1px dashed @kt-line;
  margin-top: 4px;
}
.grad-bar {
  position: relative;
  height: 20px;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  margin: 6px 0 @kt-s1;
  cursor: copy;
}
.grad-stop {
  position: absolute;
  top: 2px;
  width: 12px;
  height: 16px;
  border: 1px solid @kt-text;
  border-radius: @kt-r-ctl;
  box-shadow: 0 0 0 1px @kt-canvas;
  transform: translateX(-50%);
  cursor: ew-resize;
}
.grad-stop.on {
  top: 0;
  height: 20px;
  border-color: @kt-blue;
  box-shadow: 0 0 0 2px @kt-blue, 0 0 0 3px @kt-canvas;
  z-index: 2;
}
.grad-presets {
  border-top: 1px dashed @kt-line;
  margin-top: @kt-s2;
  padding-top: @kt-s2;
}
.grad-presets-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: @kt-s2;
}
.grad-star {
  color: @kt-muted;
}
.grad-preset-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: @kt-grid-gap;
  margin-top: @kt-s1;
}
.grad-preset {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 2px;
  padding: @kt-s1;
  min-width: 0;
  background: @kt-canvas;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  color: @kt-muted;
  cursor: pointer;
}
.grad-preset:hover {
  border-color: @kt-blue;
  color: @kt-text;
}
.grad-swatch {
  display: block;
  width: 100%;
  height: 18px;
  border-radius: @kt-r-ctl;
  border: 1px solid @kt-line;
}
.grad-preset-name {
  display: block;
  font-size: @kt-fs-aux;
  line-height: 1.25;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.grad-fav-hint {
  margin-top: @kt-s1;
  color: @kt-muted;
  font-size: @kt-fs-aux;
}
.fx-svg-note {
  background: @kt-surface;
  color: @kt-num;
  border: 1px solid @kt-num;
  border-radius: @kt-r-ctl;
  padding: @kt-s1 @kt-s2;
  font-size: @kt-fs-label;
  line-height: 1.5;
  margin: 6px 0;
}
.fx-scale-toggle {
  cursor: pointer;
  font-size: @kt-fs-label;
}
.fx-template-row {
  display: flex;
  align-items: center;
  gap: @kt-s2;
  min-height: 30px;
  box-sizing: border-box;
  padding: @kt-s2 @kt-s3;
  color: @kt-text;
  font-size: @kt-fs-label;
}
.fx-template-follow,
.fx-template-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  white-space: nowrap;
}
.fx-template-follow {
  cursor: pointer;
}
.fx-template-icon {
  display: inline-flex;
  align-items: center;
  color: @kt-muted;
  flex: none;
}
.fx-template-grow {
  flex: 1 1 auto;
  min-width: 0;
}
.fx-template-count {
  color: @kt-muted;
  font-size: @kt-fs-aux;
  white-space: nowrap;
}
.fx-template-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: none;
  white-space: nowrap;
  border-color: @kt-line;
}
.fx-template-btn .fx-template-icon {
  color: inherit;
}
.fx-template-btn:hover:not(:disabled) {
  background: @kt-hover-bg;
  border-color: @kt-muted;
  color: @kt-text;
}
.fx-template-btn:disabled {
  opacity: @kt-disabled-opacity;
  cursor: not-allowed;
}
.fx-template-hint {
  padding: 0 @kt-s3 @kt-s2;
  color: @kt-muted;
  font-size: @kt-fs-aux;
  line-height: 1.4;
}
.fx-switch {
  position: relative;
  display: inline-flex;
  width: 28px;
  height: 16px;
  flex: none;
}
.fx-switch input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.fx-switch-track {
  box-sizing: border-box;
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 999px;
  background: @kt-line;
  border: 1px solid @kt-line;
  pointer-events: none;
  transition: background @kt-transition, border-color @kt-transition;
}
.fx-switch-thumb {
  position: absolute;
  top: 2px;
  left: 2px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: @kt-muted;
  transition: transform @kt-transition, background @kt-transition;
}
.fx-switch input:checked + .fx-switch-track {
  background: @kt-blue;
  border-color: @kt-blue;
}
.fx-switch input:checked + .fx-switch-track .fx-switch-thumb {
  transform: translateX(12px);
  background: @kt-text;
}
.fx-switch input:focus-visible + .fx-switch-track {
  box-shadow: @kt-focus-ring;
}
.fx-char-row {
  display: flex;
  flex-wrap: wrap;
  gap: @kt-s1;
  padding: @kt-s2 @kt-s3;
}
.fx-char-row button {
  min-width: 28px;
  padding: @kt-s1 @kt-s2;
  background: @kt-line;
  color: @kt-text;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  cursor: pointer;
}
.fx-char-row button.on {
  background: @kt-blue;
  color: @kt-text;
}
.fx-presets {
  border-top: 1px solid @kt-line;
  margin-top: 8px;
  padding: @kt-s2 @kt-s3;
}
.fx-preset-row {
  display: flex;
  gap: @kt-s2;
  margin-top: 6px;
}
.fx-preset-name {
  flex: 1;
  text-align: left;
}
.fx-preset-empty {
  color: @kt-muted;
  margin-top: 6px;
}
.fx-section-label {
  font-size: @kt-fs-aux;
  font-weight: @kt-fw-head;
  color: @kt-muted;
  padding: @kt-s2 @kt-s3;
}
.fx-add {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: @kt-s2;
  padding: @kt-s2 @kt-s3;
}
.fx-add button {
  padding: @kt-s1 @kt-s2;
  background: @kt-surface;
  color: @kt-text;
  border: 1px solid @kt-line;
  border-radius: @kt-r-ctl;
  cursor: pointer;
  font-size: @kt-fs-label;
}
.fx-add button:hover {
  background: @kt-blue;
  border-color: @kt-blue;
}
</style>
