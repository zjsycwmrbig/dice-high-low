/**
 * Optional Zero-Server LAN P2P Helper via WebRTC DataChannel
 *
 * Uses manual Offer/Answer code exchange so two browsers on the same LAN
 * can connect directly without any signaling backend.
 */

const ICE_CONFIG = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
};

function waitForIceComplete(pc, timeoutMs = 4000) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(timer);
        resolve();
      }
    });
  });
}

function encodeSignal(desc) {
  return btoa(unescape(encodeURIComponent(JSON.stringify(desc))));
}

function decodeSignal(code) {
  return JSON.parse(decodeURIComponent(escape(atob(code.trim()))));
}

export class LanPeer {
  constructor({ onMessage, onStatus }) {
    this.pc = new RTCPeerConnection(ICE_CONFIG);
    this.dc = null;
    this.onMessage = onMessage || (() => {});
    this.onStatus = onStatus || (() => {});

    this.pc.onconnectionstatechange = () => {
      this.onStatus(this.pc.connectionState);
    };
  }

  _bindChannel(channel) {
    this.dc = channel;
    this.dc.onopen = () => this.onStatus("connected");
    this.dc.onclose = () => this.onStatus("disconnected");
    this.dc.onmessage = (ev) => {
      try {
        this.onMessage(JSON.parse(ev.data));
      } catch {
        this.onMessage(ev.data);
      }
    };
  }

  async createHostOffer() {
    this._bindChannel(this.pc.createDataChannel("aigame-lan"));
    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    await waitForIceComplete(this.pc);
    return encodeSignal(this.pc.localDescription);
  }

  async acceptHostAnswer(answerCode) {
    await this.pc.setRemoteDescription(decodeSignal(answerCode));
  }

  async joinWithOffer(offerCode) {
    this.pc.ondatachannel = (ev) => this._bindChannel(ev.channel);
    await this.pc.setRemoteDescription(decodeSignal(offerCode));
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    await waitForIceComplete(this.pc);
    return encodeSignal(this.pc.localDescription);
  }

  send(payload) {
    if (this.dc && this.dc.readyState === "open") {
      this.dc.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  close() {
    if (this.dc) this.dc.close();
    this.pc.close();
  }
}
