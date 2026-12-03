import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

/**
 * Create a GLTFLoader configured to load both ordinary GLB assets and models
 * compressed with EXT_meshopt_compression. Existing uncompressed GLBs remain
 * fully supported; the decoder is only used when a model declares the extension.
 */
export function createGLTFLoader(manager) {
  const loader = new GLTFLoader(manager);
  loader.setMeshoptDecoder(MeshoptDecoder);
  // Share downloads: the same GLB asked for by several systems is fetched from the network once.
  const stock = loader.load.bind(loader);
  loader.load = function loadShared(url, onLoad, onProgress, onError) {
    const once = typeof window !== 'undefined' ? window.__kanoFetchOnce : null;
    if (typeof once !== 'function' || typeof url !== 'string') return stock(url, onLoad, onProgress, onError);
    const full = this.path && !/^(?:[a-z]+:)?\/\//i.test(url) ? this.path + url : url;
    const base = this.resourcePath || this.path || full.slice(0, full.lastIndexOf('/') + 1);
    once(full)
      .then((r) => {
        if (!r.ok || !r.buffer) throw new Error(`HTTP ${r.status} ${full}`);
        this.parse(r.buffer.slice(0), base, onLoad, onError);
      })
      .catch((error) => { if (onError) onError(error); else console.error(error); });
  };
  return loader;
}

export default createGLTFLoader;
