/* eslint-disable camelcase */
import FuncMap from './funcMap.js';
import { createStorage, Storage } from './customStorage.js';
import WombatLocation from './wombatLocation.js';
import AutoFetcher from './autoFetcher.js';
import { SyncXHRCache } from './syncxhr.js';
import { wrapEventListener, wrapSameOriginEventListener } from './listeners.js';
import {
  addToStringTagToClass,
  autobind,
  ThrowExceptions
} from './wombatUtils.js';

import { postToGetUrl } from 'warcio/utils';

/**
 * @param {Window} $wbwindow
 * @param {Object} wbinfo
 */
function Wombat($wbwindow, wbinfo) {
  if (!(this instanceof Wombat)) return new Wombat($wbwindow, wbinfo);

  /** @type {boolean} */
  this.debug_rw = false;

  /** @type {Window} */
  this.$wbwindow = $wbwindow;
  this.WBWindow = Window;
  this.URL = URL;

  this.origHost = $wbwindow.location.host;
  this.origHostname = $wbwindow.location.hostname;
  this.origProtocol = $wbwindow.location.protocol;

  /** @type {string} */
  this.HTTP_PREFIX = 'http://';

  /** @type {string} */
  this.HTTPS_PREFIX = 'https://';

  /** @type {string} */
  this.REL_PREFIX = '//';

  /** @type {Array<string>} */
  this.VALID_PREFIXES = [this.HTTP_PREFIX, this.HTTPS_PREFIX, this.REL_PREFIX];

  /** @type {Array<string>} */
  this.IGNORE_PREFIXES = [
    '#',
    'about:',
    'data:',
    'blob:',
    'mailto:',
    'javascript:',
    '{',
    '*'
  ];
  if ('ignore_prefixes' in wbinfo) {
    this.IGNORE_PREFIXES = this.IGNORE_PREFIXES.concat(wbinfo.ignore_prefixes);
  }

  this.WB_CHECK_THIS_FUNC = '_____WB$wombat$check$this$function_____';
  this.WB_ASSIGN_FUNC = '_____WB$wombat$assign$function_____';

  this.WB_MODULE_DECL_RX = /import.*\/__wb_module_decl.js/;

  this.SKIP_OWN_FUNC_PROPS = [
    'name',
    'length',
    '__WB_is_native_func__',
    'arguments',
    'caller',
    'callee',
    'prototype'
  ];

  this.OVERRIDE_PROPS = [
    'window',
    'self',
    'document',
    'location',
    'top',
    'parent',
    'frames',
    'opener'
  ];

  /** @type {function(qualifiedName: string, value: string): void} */
  this.wb_setAttribute = $wbwindow.Element.prototype.setAttribute;

  /** @type {function(qualifiedName: string): ?string} */
  this.wb_getAttribute = $wbwindow.Element.prototype.getAttribute;

  /** @type {function(): string} */
  this.wb_funToString = Function.prototype.toString;

  /** @type {AutoFetcher} */
  this.WBAutoFetchWorker = null;

  /** @type {boolean} */
  this.wbUseAFWorker =
    wbinfo.enable_auto_fetch && $wbwindow.Worker != null && wbinfo.is_live;

  /** @type {string} */
  this.wb_rel_prefix = '';

  /** @type {boolean} */
  this.wb_wombat_updating = false;

  /** @type {FuncMap} */
  this.message_listeners = new FuncMap();

  /** @type {FuncMap} */
  this.storage_listeners = new FuncMap();

  /**
   * rewrite modifiers for <link href="URL" rel="import|preload" as="x">
   * expressed as as-value -> modifier
   * @type {Object}
   */
  this.linkAsTypes = {
    script: 'js_',
    worker: 'js_',
    style: 'cs_',
    image: 'im_',
    document: 'if_',
    fetch: 'mp_',
    font: 'oe_',
    audio: 'oe_',
    video: 'oe_',
    embed: 'oe_',
    object: 'oe_',
    track: 'oe_',
    // the following cover the default case
    '': 'mp_',
    null: 'mp_',
    undefined: 'mp_'
  };

  /**
   * rewrite modifiers for <link href="URL" rel="x"> and or
   * <link href="URL" rel="x" as="y"> expressed as a mapping of
   * rel -> modifier or rel -> as -> modifier
   * @type {Object}
   */
  this.linkTagMods = {
    linkRelToAs: {
      import: this.linkAsTypes,
      preload: this.linkAsTypes
    },
    stylesheet: 'cs_',
    // the following cover the default case
    null: 'mp_',
    undefined: 'mp_',
    '': 'mp_'
  };

  /**
   * pre-computed modifiers for each tag
   * @type {Object}
   */
  this.tagToMod = {
    A: { href: 'mp_' },
    AREA: { href: 'mp_' },
    AUDIO: { src: 'oe_', poster: 'im_' },
    BASE: { href: 'mp_' },
    EMBED: { src: 'oe_' },
    FORM: { action: 'mp_' },
    FRAME: { src: 'fr_' },
    IFRAME: { src: 'if_' },
    IMAGE: { href: 'im_', 'xlink:href': 'im_' },
    IMG: { src: 'im_', srcset: 'im_' },
    INPUT: { src: 'oe_' },
    INS: { cite: 'mp_' },
    META: { content: 'mp_' },
    OBJECT: { data: 'oe_', codebase: 'oe_' },
    Q: { cite: 'mp_' },
    // covers both HTML and SVG script element,
    SCRIPT: { src: 'js_', 'xlink:href': 'js_' },
    SOURCE: { src: 'oe_', srcset: 'oe_' },
    TRACK: { src: 'oe_' },
    VIDEO: { src: 'oe_', poster: 'im_' },
    image: { href: 'im_', 'xlink:href': 'im_' }
  };

  /** @type {Array<string>} */
  this.URL_PROPS = [
    'href',
    'hash',
    'pathname',
    'host',
    'hostname',
    'protocol',
    'origin',
    'search',
    'port'
  ];

  /** @type {Object} */
  this.wb_info = wbinfo;

  /**
   * custom options
   * @type {Object}
   */
  this.wb_opts = wbinfo.wombat_opts;

  /** @type {string} */
  this.wb_replay_prefix = wbinfo.prefix;

  /** @type {boolean} */
  this.wb_is_proxy = this.wb_info.proxy_magic || !this.wb_replay_prefix;

  /** @type {string} */
  this.wb_info.top_host = this.wb_info.top_host || '*';

  /** @type {string} */
  this.wb_curr_host =
    $wbwindow.location.protocol + '//' + $wbwindow.location.host;

  /** @type {Object} */
  this.wb_info.wombat_opts = this.wb_info.wombat_opts || {};

  /** @type {string} */
  this.wb_orig_scheme = this.wb_info.wombat_scheme + '://';
  /** @type {string} */
  this.wb_orig_origin = this.wb_orig_scheme + this.wb_info.wombat_host;

  /** @type {string} */
  this.wb_abs_prefix = this.wb_replay_prefix;

  /** @type {string} */
  this.wb_capture_date_part = '';
  if (!this.wb_info.is_live && this.wb_info.wombat_ts) {
    this.wb_capture_date_part = '/' + this.wb_info.wombat_ts + '/';
  }

  /** @type {string} */
  this.isChromiumExtension = false;

  /** @type {Array<string>} */
  this.BAD_PREFIXES = [
    'http:' + this.wb_replay_prefix,
    'https:' + this.wb_replay_prefix,
    'http:/' + this.wb_replay_prefix,
    'https:/' + this.wb_replay_prefix
  ];

  /** @type {RegExp} */
  this.hostnamePortRe = /^[\w-]+(\.[\w-_]+)+(:\d+)(\/|$)/;

  /** @type {RegExp} */
  this.ipPortRe = /^\d+\.\d+\.\d+\.\d+(:\d+)?(\/|$)/;

  /** @type {RegExp} */
  this.workerBlobRe = /__WB_pmw\(.*?\)\.(?=postMessage\()/g;
  /** @type {RegExp} */
  this.rmCheckThisInjectRe = /_____WB\$wombat\$check\$this\$function_____\(.*?\)/g;

  /** @type {RegExp} */
  this.STYLE_REGEX = /(url\s*\(\s*[\\"']*)([^)'"]+)([\\"']*\s*\)?)/gi;

  /** @type {RegExp} */
  this.IMPORT_REGEX = /(@import\s*[\\"']*)([^)'";]+)([\\"']*\s*;?)/gi;

  /** @type {RegExp} */
  this.IMPORT_JS_REGEX = /^(import\s*\(['"]+)([^'"]+)(["'])/i;

  /** @type {RegExp} */
  this.IMPORT_JS_CALL = /[^$.]\bimport\s*\(/g;

  /** @type {RegExp} */
  this.no_wombatRe = /WB_wombat_/g;

  /** @type {RegExp} */
  this.srcsetRe = /\s*(\S*\s+[\d.]+[wx]),|(?:\s*,(?:\s+|(?=https?:)))/;

  /** @type {RegExp} */
  this.cookie_path_regex = /\bPath='?"?([^;'"\s]+)/i;

  /** @type {RegExp} */
  this.cookie_domain_regex = /\bDomain=([^;'"\s]+)/i;

  /** @type {RegExp} */
  this.cookie_expires_regex = /\b(Expires|Max-Age)=([^;'"]+)/gi;

  /** @type {RegExp} */
  this.SetCookieRe = /,(?![|])/;

  /** @type {RegExp} */
  this.IP_RX = /^(\d)+\.(\d)+\.(\d)+\.(\d)+$/;

  /** @type {RegExp} */
  this.REPLACE_MOD = /(\/[\d]*)([\w]+_)(?=\/)/;

  /** @type {RegExp} */
  this.FullHTMLRegex = /^\s*<(?:html|head|body|frameset|frame|!doctype html)/i;

  /** @type {RegExp} */
  this.IsTagRegex = /^\s*</;

  /** @type {RegExp} */
  this.DotPostMessageRe = /(\.postMessage\s*\()/;

  /** @type {RegExp} */
  this.extractPageUnderModifierRE = /\/(?:[0-9]{14})?([a-z]{2, 3}_)\//;

  /** @type {string} */
  this.write_buff = '';

  var eTargetProto = ($wbwindow.EventTarget || {}).prototype;
  /** @type {Object} */
  this.utilFns = {
    cspViolationListener: function(e) {
      console.group('CSP Violation');
      console.log('Replayed Page URL', window.WB_wombat_location.href);
      console.log('The documentURI', e.documentURI);
      console.log('The blocked URL', e.blockedURI);
      console.log('The directive violated', e.violatedDirective);
      console.log('Our policy', e.originalPolicy);
      if (e.sourceFile) {
        var fileInfo = 'File: ' + e.sourceFile;
        if (e.lineNumber && e.columnNumber) {
          fileInfo += ' @ ' + e.lineNumber + ':' + e.columnNumber;
        } else if (e.lineNumber) {
          fileInfo += ' @ ' + e.lineNumber;
        }
        console.log(fileInfo);
      }
      console.groupEnd();
    },
    addEventListener: eTargetProto.addEventListener,
    removeEventListener: eTargetProto.removeEventListener,
    // some sites do funky things with the toString function
    // (e.g. if used throw error or deny operation) hence we
    // need a surefire and safe way to tell us what an object
    // or function is hence Objects native toString
    objToString: Object.prototype.toString,
    wbSheetMediaQChecker: null,
    XHRopen: null,
    XHRsend: null
  };
  /**
   * @type {{yesNo: boolean, added: boolean}}
   */
  this.showCSPViolations = { yesNo: false, added: false };
  autobind(this);
  // this._addRemoveCSPViolationListener(true);
}

/**
 * Performs the initialization of wombat's internals:
 *  - {@link initTopFrame}
 *  - {@link initWombatLoc}
 *  - {@link initWombatTop}
 *  - {@link initAutoFetchWorker}
 *  - initializes the wb_rel_prefix property
 *  - initializes the wb_unrewrite_rx property
 *  - if we are in framed replay mode and the wb_info mod is not bn_
 *    {@link initTopFrameNotify} is called
 * @private
 */
Wombat.prototype._internalInit = function() {
  this.initTopFrame(this.$wbwindow);
  this.initWombatLoc(this.$wbwindow);
  this.initWombatTop(this.$wbwindow);
  // updated wb_unrewrite_rx for imgur.com
  var wb_origin = this.$wbwindow.__WB_replay_top.location.origin;
  var wb_host = this.$wbwindow.__WB_replay_top.location.host;
  var wb_proto = this.$wbwindow.__WB_replay_top.location.protocol;
  if (this.wb_replay_prefix && this.wb_replay_prefix.indexOf(wb_origin) === 0) {
    this.wb_rel_prefix = this.wb_replay_prefix.substring(wb_origin.length);
  } else {
    this.wb_rel_prefix = this.wb_replay_prefix;
  }
  this.wb_prefixes = [this.wb_abs_prefix, this.wb_rel_prefix];

  // make the protocol and host optional now
  var rx =
    '((' + wb_proto + ')?//' + wb_host + ')?' + this.wb_rel_prefix + '[^/]+/';
  this.wb_unrewrite_rx = new RegExp(rx, 'g');

  if (this.wb_info.is_framed && this.wb_info.mod !== 'bn_') {
    this.initTopFrameNotify(this.wb_info);
  }
  this.initAutoFetchWorker();
};

/**
 * Internal function that adds a "securitypolicyviolation" event listener
 * to the document that will log any CSP violations in a nicer way than
 * is the default
 *
 * If the yesNo argument is true, the event listener is added, otherwise
 * it is removed
 * @param {boolean} yesNo
 * @private
 */
Wombat.prototype._addRemoveCSPViolationListener = function(yesNo) {
  this.showCSPViolations.yesNo = yesNo;
  if (this.showCSPViolations.yesNo && !this.showCSPViolations.added) {
    this.showCSPViolations.added = true;
    this._addEventListener(
      document,
      'securitypolicyviolation',
      this.utilFns.cspViolationListener
    );
  } else {
    this.showCSPViolations.added = false;
    this._removeEventListener(
      document,
      'securitypolicyviolation',
      this.utilFns.cspViolationListener
    );
  }
};

/**
 * Adds the supplied event listener on the supplied event target
 * @param {Object} obj
 * @param {string} event
 * @param {Function} fun
 * @return {*}
 * @private
 */
Wombat.prototype._addEventListener = function(obj, event, fun) {
  if (this.utilFns.addEventListener) {
    return this.utilFns.addEventListener.call(obj, event, fun);
  }
  obj.addEventListener(event, fun);
};

/**
 * Removes the supplied event listener on the supplied event target
 * @param {Object} obj
 * @param {string} event
 * @param {Function} fun
 * @return {*}
 * @private
 */
Wombat.prototype._removeEventListener = function(obj, event, fun) {
  if (this.utilFns.removeEventListener) {
    return this.utilFns.removeEventListener.call(obj, event, fun);
  }
  obj.removeEventListener(event, fun);
};

/**
 * Extracts the modifier (i.e. mp\_, if\_, ...) the page is under that wombat is
 * operating in. If extracting the modifier fails for some reason mp\_ is returned.
 * Used to ensure the correct modifier is used for rewriting the service workers scope.
 * @return {string}
 */
Wombat.prototype.getPageUnderModifier = function() {
  try {
    var pageUnderModifier = this.extractPageUnderModifierRE.exec(
      location.pathname
    );
    if (pageUnderModifier && pageUnderModifier[1]) {
      var mod = pageUnderModifier[1].trim();
      return mod || 'mp_';
    }
  } catch (e) {}
  return 'mp_';
};

/**
 * Returns T/F indicating if the supplied function is a native function
 * or not. The test checks for the presence of the substring `'[native code]'`
 * in the result of calling `toString` on the function
 * @param {Function} funToTest - The function to be tested
 * @return {boolean}
 */
Wombat.prototype.isNativeFunction = function(funToTest) {
  if (!funToTest || typeof funToTest !== 'function') return false;
  var str = this.wb_funToString.call(funToTest);

  if (str.indexOf('[native code]') == -1) {
    return false;
  }
  if (funToTest.__WB_is_native_func__ !== undefined) {
    return !!funToTest.__WB_is_native_func__;
  }
  return true;
};

/**
 * Returns T/F indicating if the supplied argument is a string or not
 * @param {*} arg
 * @return {boolean}
 */
Wombat.prototype.isString = function(arg) {
  return arg != null && Object.getPrototypeOf(arg) === String.prototype;
};

/**
 * Create blob for content, convert to service-worker based blob URL
 * set iframe to remove blob URL on unload
 *
 */

Wombat.prototype.blobUrlForIframe = function(iframe, string) {
  var blob = new Blob([string], { type: 'text/html' });
  var url = this.URL.createObjectURL(blob);
  var URL = this.URL;

  iframe.__wb_blobSrc = url;
  iframe.addEventListener(
    'load',
    function() {
      if (iframe.__wb_blobSrc) {
        URL.revokeObjectURL(iframe.__wb_blobSrc);
        iframe.__wb_blobSrc = null;
      }
    },
    { once: true }
  );

  iframe.__wb_origSrc = iframe.src;
  var blobIdUrl = url.slice(url.lastIndexOf('/') + 1) + '/' + this.wb_info.url;
  iframe.src =
    this.wb_info.prefix + this.wb_info.request_ts + 'mp_/blob:' + blobIdUrl;
};

/**
 * Returns T/F indicating if the supplied element may have attributes that
 * are auto-fetched
 * @param {Element} elem
 * @return {boolean}
 */
Wombat.prototype.isSavedSrcSrcset = function(elem) {
  switch (elem.tagName) {
    case 'IMG':
    case 'VIDEO':
    case 'AUDIO':
      return true;
    case 'SOURCE':
      if (!elem.parentElement) return false;
      switch (elem.parentElement.tagName) {
        case 'PICTURE':
        case 'VIDEO':
        case 'AUDIO':
          return true;
        default:
          return false;
      }
    default:
      return false;
  }
};

/**
 * Returns T/F indicating if the supplied element is an Image element that
 * may have srcset values to be sent to the backing auto-fetch worker
 * @param {Element} elem
 * @return {boolean}
 */
Wombat.prototype.isSavedDataSrcSrcset = function(elem) {
  if (elem.dataset && elem.dataset.srcset != null) {
    return this.isSavedSrcSrcset(elem);
  }
  return false;
};

/**
 * Determines if the supplied string is an host URL
 * @param {string} str
 * @return {boolean}
 */
Wombat.prototype.isHostUrl = function(str) {
  // Good guess that's its a hostname
  if (str.indexOf('www.') === 0) {
    return true;
  }

  // hostname:port (port required)
  var matches = str.match(this.hostnamePortRe);
  if (matches && matches[0].length < 64) {
    return true;
  }

  // ip:port
  matches = str.match(this.ipPortRe);
  if (matches) {
    return matches[0].length < 64;
  }
  return false;
};

/**
 * Returns T/F indicating if the supplied object is the arguments object
 * @param {*} maybeArgumentsObj
 * @return {boolean}
 */
Wombat.prototype.isArgumentsObj = function(maybeArgumentsObj) {
  if (
    !maybeArgumentsObj ||
    !(typeof maybeArgumentsObj.toString === 'function')
  ) {
    return false;
  }
  try {
    return (
      this.utilFns.objToString.call(maybeArgumentsObj) === '[object Arguments]'
    );
  } catch (e) {
    return false;
  }
};

/**
 * Ensures that each element in the supplied arguments object or
 * array is deproxied handling cases where we can not modify the
 * supplied object returning a new or modified object with the
 * exect elements/properties
 * @param {*} maybeArgumentsObj
 * @return {*}
 */
Wombat.prototype.deproxyArrayHandlingArgumentsObj = function(
  maybeArgumentsObj
) {
  if (
    !maybeArgumentsObj ||
    maybeArgumentsObj instanceof NodeList ||
    !maybeArgumentsObj.length
  ) {
    return maybeArgumentsObj;
  }
  var args = this.isArgumentsObj(maybeArgumentsObj)
    ? new Array(maybeArgumentsObj.length)
    : maybeArgumentsObj;
  for (var i = 0; i < maybeArgumentsObj.length; ++i) {
    const res = this.proxyToObj(maybeArgumentsObj[i]);
    if (res !== args[i]) {
      args[i] = res;
    }
  }
  return args;
};

/**
 * Determines if a string starts with the supplied prefix.
 * If it does the matching prefix is returned otherwise undefined.
 * @param {?string} string
 * @param {string} prefix
 * @return {?string}
 */
Wombat.prototype.startsWith = function(string, prefix) {
  if (!string) return undefined;
  return string.indexOf(prefix) === 0 ? prefix : undefined;
};

/**
 * Determines if a string starts with the supplied array of prefixes.
 * If it does the matching prefix is returned otherwise undefined.
 * @param {?string} string
 * @param {Array<string>} prefixes
 * @return {?string}
 */
Wombat.prototype.startsWithOneOf = function(string, prefixes) {
  if (!string) return undefined;
  for (var i = 0; i < prefixes.length; i++) {
    if (string.indexOf(prefixes[i]) === 0) {
      return prefixes[i];
    }
  }
  return undefined;
};

/**
 * Determines if a string ends with the supplied suffix.
 * If it does the suffix is returned otherwise undefined.
 * @param {?string} str
 * @param {string} suffix
 * @return {?string}
 */
Wombat.prototype.endsWith = function(str, suffix) {
  if (!str) return undefined;
  if (str.indexOf(suffix, str.length - suffix.length) !== -1) {
    return suffix;
  }
  return undefined;
};

/**
 * Returns T/F indicating if the supplied tag name and attribute name
 * combination are to be rewritten
 * @param {string} tagName
 * @param {string} attr
 * @return {boolean}
 */
Wombat.prototype.shouldRewriteAttr = function(tagName, attr) {
  switch (attr) {
    case 'href':
    case 'src':
    case 'xlink:href':
      return true;
  }
  if (
    tagName &&
    this.tagToMod[tagName] &&
    this.tagToMod[tagName][attr] !== undefined
  ) {
    return true;
  }
  return (
    (tagName === 'VIDEO' && attr === 'poster') ||
    (tagName === 'META' && attr === 'content')
  );
};

/**
 * Returns T/F indicating if the script tag being rewritten should not
 * have its text contents wrapped based on the supplied script type.
 * @param {?string} scriptType
 * @return {boolean}
 */
Wombat.prototype.skipWrapScriptBasedOnType = function(scriptType) {
  if (!scriptType) return false;
  if (
    scriptType.indexOf('javascript') >= 0 ||
    scriptType.indexOf('ecmascript') >= 0
  )
    return false;
  if (scriptType.indexOf('json') >= 0) return true;
  if (scriptType.indexOf('text/') >= 0) return true;
  return false;
};

/**
 * Returns T/F indicating if the script tag being rewritten should not
 * have its text contents wrapped based on heuristic analysis of its
 * text contents.
 * @param {?string} text
 * @return {boolean}
 */
Wombat.prototype.skipWrapScriptTextBasedOnText = function(text, excludes) {
  if (
    !text ||
    text.indexOf(this.WB_ASSIGN_FUNC) >= 0 ||
    text.indexOf('<') === 0
  ) {
    return true;
  }

  if (text.match(this.WB_MODULE_DECL_RX)) {
    return true;
  }

  let found = false;

  for (const prop of this.OVERRIDE_PROPS) {
    const inx = text.indexOf(prop);
    if (inx >= 0) {
      if (text.indexOf('var ' + prop) >= 0) {
        excludes.push(prop);
      }
      found = true;
    }
  }

  return !found;
};

/**
 * Returns T/F indicating if the supplied DOM Node has child Elements/Nodes.
 * Note this function should be used when the Node(s) being considered can
 * be null/undefined.
 * @param {Node} node
 * @return {boolean}
 */
Wombat.prototype.nodeHasChildren = function(node) {
  if (!node) return false;
  if (typeof node.hasChildNodes === 'function') return node.hasChildNodes();
  var kids = node.children || node.childNodes;
  if (kids) return kids.length > 0;
  return false;
};

/**
 * Returns the correct rewrite modifier for the supplied element and
 * attribute combination if one exists otherwise mp_.
 * Used by
 *  - {@link performAttributeRewrite}
 *  - {@link rewriteFrameSrc}
 *  - {@link initElementGetSetAttributeOverride}
 *  - {@link overrideHrefAttr}
 *
 * @param {*} elem
 * @param {string} attrName
 * @return {?string}
 */
Wombat.prototype.rwModForElement = function(elem, attrName) {
  if (!elem) return undefined;
  // the default modifier, if none is supplied to rewrite_url, is mp_
  var mod = 'mp_';
  if (elem.tagName === 'LINK' && attrName === 'href') {
    // link types are always ASCII case-insensitive, and must be compared as such.
    // https://html.spec.whatwg.org/multipage/links.html#linkTypes
    if (elem.rel) {
      var relV = elem.rel.trim().toLowerCase();
      var asV = this.wb_getAttribute.call(elem, 'as');
      if (asV && this.linkTagMods.linkRelToAs[relV] != null) {
        var asMods = this.linkTagMods.linkRelToAs[relV];
        mod = asMods[asV.toLowerCase()];
      } else if (this.linkTagMods[relV] != null) {
        mod = this.linkTagMods[relV];
      }
    }
  } else if (elem.tagName === 'SCRIPT') {
    return elem.type === 'module' ? 'esm_' : 'js_';
  } else {
    // check if this element has an rewrite modifiers and set mod to it if it does
    var maybeMod = this.tagToMod[elem.tagName];
    if (maybeMod != null) {
      mod = maybeMod[attrName];
    }
  }
  return mod;
};

/**
 * Removes the server-side rewriter's record of an attribute's pre-rewrite
 * value, the attribute being about to get a new one.
 *
 * A script's "src" also sets the "__$removedWBOSRC$__" flag, as before. Other
 * attributes do not: that flag is per element, and an element can record one
 * attribute and not another.
 *
 * See also {@link retrieveWBOSRC}
 * @param {Element} elem
 * @param {string} [attrName]
 */
Wombat.prototype.removeWBOSRC = function(elem, attrName = 'src') {
  if (
    elem.tagName === 'SCRIPT' &&
    attrName === 'src' &&
    !elem.__$removedWBOSRC$__
  ) {
    if (elem.hasAttribute('__wb_orig_src')) {
      elem.removeAttribute('__wb_orig_src');
    }
    elem.__$removedWBOSRC$__ = true;
    return;
  }
  if (!attrName) return;
  var origName = this.wbOrigAttrName(attrName);
  if (elem.hasAttribute(origName)) {
    elem.removeAttribute(origName);
  }
};

/**
 * The attribute holding attrName's pre-rewrite value. "src" resolves to the
 * historical "__wb_orig_src", so existing archives are unaffected.
 * @param {string} attrName
 * @return {string}
 */
Wombat.prototype.wbOrigAttrName = function(attrName) {
  return '__wb_orig_' + attrName;
};

/**
 * The pre-rewrite value of an attribute, as recorded by the server-side
 * rewriter, or undefined if it recorded none.
 *
 * Without it getAttribute falls back to extractOriginalURL, which can only
 * reverse rewrites wombat itself performed, and so prepends the original
 * scheme to a value that was rewritten at scrape time.
 *
 * See also {@link removeWBOSRC}
 * @param {Element} elem
 * @param {string} [attrName] defaults to a script's "src"
 * @return {?string}
 */
Wombat.prototype.retrieveWBOSRC = function(elem, attrName = 'src') {
  if (
    elem.tagName === 'SCRIPT' &&
    attrName === 'src' &&
    !elem.__$removedWBOSRC$__
  ) {
    var maybeWBOSRC;
    if (this.wb_getAttribute) {
      maybeWBOSRC = this.wb_getAttribute.call(elem, '__wb_orig_src');
    } else {
      maybeWBOSRC = elem.getAttribute('__wb_orig_src');
    }
    if (maybeWBOSRC == null) elem.__$removedWBOSRC$__ = true;
    return maybeWBOSRC;
  }
  if (!attrName) return undefined;
  var origName = this.wbOrigAttrName(attrName);
  var stored = this.wb_getAttribute
    ? this.wb_getAttribute.call(elem, origName)
    : elem.getAttribute(origName);
  return stored == null ? undefined : stored;
};

/**
 * Wraps the supplied text contents of a script tag with the required Wombat setup
 * @param {?string} scriptText
 * @return {string}
 */
Wombat.prototype.wrapScriptTextJsProxy = function(scriptText, excludes = []) {
  let prefix =
    'var _____WB$wombat$assign$function_____ = function(name) {return ' +
    '(self._wb_wombat && self._wb_wombat.local_init && self._wb_wombat.local_init(name)) || self[name]; };\n' +
    'if (!self.__WB_pmw) { self.__WB_pmw = function(obj) { ' +
    'this.__WB_source = obj; return this; } }\n{\n';

  for (const prop of this.OVERRIDE_PROPS) {
    if (!excludes.includes(prop)) {
      prefix += `let ${prop} = _____WB$wombat$assign$function_____("${prop}");\n`;
    }
  }

  prefix += '{\n';

  scriptText = scriptText.replace(this.IMPORT_JS_CALL, x =>
    x.replace('import', '____wb_rewrite_import__')
  );
  scriptText = scriptText.replace(
    this.DotPostMessageRe,
    '.__WB_pmw(self.window)$1'
  );

  return prefix + scriptText + '\n\n}}';
};

/**
 * Calls the supplied function when the supplied element undergoes mutations
 * @param elem
 * @param func
 * @return {boolean}
 */
Wombat.prototype.watchElem = function(elem, func) {
  if (!this.$wbwindow.MutationObserver) {
    return false;
  }
  var m = new this.$wbwindow.MutationObserver(function(records, observer) {
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.type === 'childList') {
        for (var j = 0; j < r.addedNodes.length; j++) {
          func(r.addedNodes[j]);
        }
      }
    }
  });

  m.observe(elem, {
    childList: true,
    subtree: true
  });
};

/**
 * Reconstructs the doctype string if the supplied doctype object
 * is non null/undefined. This function is used by {@link rewriteHtmlFull}
 * in order to ensure correctness of rewriting full string of HTML that
 * started with <!doctype ...> since the innerHTML and outerHTML properties
 * do not include that.
 * @param {DocumentType} doctype
 * @return {string}
 */
Wombat.prototype.reconstructDocType = function(doctype) {
  if (doctype == null) return '';
  return (
    '<!doctype ' +
    doctype.name +
    (doctype.publicId ? ' PUBLIC "' + doctype.publicId + '"' : '') +
    (!doctype.publicId && doctype.systemId ? ' SYSTEM' : '') +
    (doctype.systemId ? ' "' + doctype.systemId + '"' : '') +
    '>'
  );
};

/**
 * Constructs the final URL for the URL rewriting process
 * @param {boolean} useRel
 * @param {string} mod
 * @param {string} url
 * @return {string}
 */
Wombat.prototype.getFinalUrl = function(useRel, mod, url) {
  var prefix = useRel ? this.wb_rel_prefix : this.wb_abs_prefix;

  if (mod == null) {
    mod = this.wb_info.mod;
  }

  // if live, don't add the timestamp
  if (!this.wb_info.is_live) {
    prefix += this.wb_info.wombat_ts;
  }

  prefix += mod;

  if (prefix[prefix.length - 1] !== '/') {
    prefix += '/';
  }

  return prefix + url;
};

/**
 * Converts the supplied relative URL to an absolute URL using URL class
 * @param {string} url
 * @param {?Document} doc
 * @return {string}
 */
Wombat.prototype.resolveRelUrl = function(url, doc) {
  var wombat = this;

  function isValidBaseURI(doc) {
    if (!doc || !doc.baseURI) {
      return false;
    }
    return (
      doc.baseURI.startsWith(wombat.HTTPS_PREFIX) ||
      doc.baseURI.startsWith(wombat.HTTP_PREFIX)
    );
  }

  var baseURI = null;
  if (isValidBaseURI(doc)) {
    baseURI = doc.baseURI;
  } else if (isValidBaseURI(this.$wbwindow.document)) {
    baseURI = this.$wbwindow.document.baseURI;
  } else {
    baseURI = this.$wbwindow.__WB_replay_top.document.baseURI;
  }

  return new this.URL(url, baseURI).href;
};

/**
 * Extracts the original URL from the supplied rewritten URL
 * @param {?string} rewrittenUrl
 * @return {string}
 */
Wombat.prototype.extractOriginalURL = function(rewrittenUrl) {
  if (!rewrittenUrl) {
    return '';
  } else if (this.wb_is_proxy) {
    // proxy mode: no extraction needed
    return rewrittenUrl;
  }

  var rwURLString = rewrittenUrl.toString();

  var url = rwURLString;

  // ignore certain urls
  if (this.startsWithOneOf(url, this.IGNORE_PREFIXES)) {
    return url;
  }

  if (url.startsWith(this.wb_info.static_prefix)) {
    return url;
  }

  var start;

  if (this.startsWith(url, this.wb_abs_prefix)) {
    start = this.wb_abs_prefix.length;
  } else if (this.wb_rel_prefix && this.startsWith(url, this.wb_rel_prefix)) {
    start = this.wb_rel_prefix.length;
  } else {
    // if no coll, start from beginning, otherwise could be part of coll..
    start = this.wb_rel_prefix ? 1 : 0;
  }

  var index = url.indexOf('/http', start);
  if (index < 0) {
    index = url.indexOf('///', start);
  }
  if (index < 0) {
    index = url.indexOf('/blob:', start);
  }
  if (index < 0) {
    index = url.indexOf('/about:blank', start);
  }

  // extract original url from wburl
  if (index >= 0) {
    url = url.substr(index + 1);
  } else {
    index = url.indexOf(this.wb_replay_prefix);
    if (index >= 0) {
      url = url.substr(index + this.wb_replay_prefix.length);
    }
    if (url.length > 4 && url.charAt(2) === '_' && url.charAt(3) === '/') {
      url = url.substr(4);
    }

    if (
      url !== rwURLString &&
      !this.startsWithOneOf(url, this.VALID_PREFIXES) &&
      !this.startsWith(url, 'blob:')
    ) {
      url = this.wb_orig_scheme + url;
    }
  }

  if (
    rwURLString.charAt(0) === '/' &&
    rwURLString.charAt(1) !== '/' &&
    this.startsWith(url, this.wb_orig_origin)
  ) {
    url = url.substr(this.wb_orig_origin.length);
  }

  if (this.startsWith(url, this.REL_PREFIX)) {
    return this.wb_info.wombat_scheme + ':' + url;
  }

  return url;
};

/**
 * Creates and returns an A tag ready for parsing the original URL
 * part of the supplied URL.
 * @param {string} maybeRewrittenURL
 * @param {?Document} doc
 * @return {HTMLAnchorElement}
 */
Wombat.prototype.makeParser = function(maybeRewrittenURL, doc) {
  var originalURL = this.extractOriginalURL(maybeRewrittenURL);
  var docElem = doc;
  if (!doc) {
    // special case: for newly opened blank windows, use the opener
    // to create parser to have the proper baseURI
    if (
      this.$wbwindow.location.href === 'about:blank' &&
      this.$wbwindow.opener
    ) {
      docElem = this.$wbwindow.opener.document;
    } else {
      docElem = this.$wbwindow.document;
    }
  }

  return this._makeURLParser(originalURL, docElem);
};

Wombat.prototype._makeURLParser = function(url, docElem) {
  try {
    return new this.URL(url, docElem.baseURI);
  } catch (e) {}

  var p = docElem.createElement('a');
  p._no_rewrite = true;
  p.href = url;
  return p;
};

/**
 * Defines a new getter and optional setter for the property on the supplied
 * object returning T/F to indicate if the new property was successfully defined
 * @param {Object} obj
 * @param {string} prop
 * @param {?function(value: *): *} setFunc
 * @param {function(): *} getFunc
 * @param {?boolean} [enumerable]
 * @return {boolean}
 */
Wombat.prototype.defProp = function(obj, prop, setFunc, getFunc, enumerable) {
  // if the property is marked as non-configurable in the current
  // browser, skip the override
  var existingDescriptor = Object.getOwnPropertyDescriptor(obj, prop);
  if (existingDescriptor && !existingDescriptor.configurable) {
    return false;
  }

  // if no getter function was supplied, skip the override.
  // See https://github.com/webrecorder/pywb/issues/147 for context
  if (!getFunc) {
    return false;
  }

  var descriptor = {
    configurable: true,
    enumerable: enumerable || false,
    get: getFunc
  };

  if (setFunc) {
    descriptor.set = setFunc;
  }

  try {
    Object.defineProperty(obj, prop, descriptor);
    return true;
  } catch (e) {
    console.warn('Failed to redefine property %s', prop, e.message);
    return false;
  }
};

/**
 * Defines a new getter for the property on the supplied object returning
 * T/F to indicate if the new property was successfully defined
 * @param {Object} obj
 * @param {string} prop
 * @param {function(): *} getFunc
 * @param {?boolean} [enumerable]
 * @return {boolean}
 */
Wombat.prototype.defGetterProp = function(obj, prop, getFunc, enumerable) {
  var existingDescriptor = Object.getOwnPropertyDescriptor(obj, prop);
  if (existingDescriptor && !existingDescriptor.configurable) {
    return false;
  }
  // if no getter function was supplied, skip the override.
  // See https://github.com/webrecorder/pywb/issues/147 for context
  if (!getFunc) return false;

  try {
    Object.defineProperty(obj, prop, {
      configurable: true,
      enumerable: enumerable || false,
      get: getFunc
    });
    return true;
  } catch (e) {
    console.warn('Failed to redefine property %s', prop, e.message);
    return false;
  }
};

/**
 * Returns the original getter function for the supplied object's property
 * @param {Object} obj
 * @param {string} prop
 * @return {function(): *}
 */
Wombat.prototype.getOrigGetter = function(obj, prop) {
  var orig_getter;

  if (obj.__lookupGetter__) {
    orig_getter = obj.__lookupGetter__(prop);
  }

  if (!orig_getter && Object.getOwnPropertyDescriptor) {
    var props = Object.getOwnPropertyDescriptor(obj, prop);
    if (props) {
      orig_getter = props.get;
    }
  }

  return orig_getter;
};

/**
 * Returns the original setter function for the supplied object's property
 * @param {Object} obj
 * @param {string} prop
 * @return {function(): *}
 */
Wombat.prototype.getOrigSetter = function(obj, prop) {
  var orig_setter;

  if (obj.__lookupSetter__) {
    orig_setter = obj.__lookupSetter__(prop);
  }

  if (!orig_setter && Object.getOwnPropertyDescriptor) {
    var props = Object.getOwnPropertyDescriptor(obj, prop);
    if (props) {
      orig_setter = props.set;
    }
  }

  return orig_setter;
};

/**
 * Returns an array containing the names of all the properties
 * that exist on the supplied object
 * @param {Object} obj
 * @return {Array<string>}
 */
Wombat.prototype.getAllOwnProps = function(obj) {
  /** @type {Array<string>} */
  var ownProps = [];

  var props = Object.getOwnPropertyNames(obj);
  var i = 0;
  for (; i < props.length; i++) {
    var prop = props[i];

    try {
      if (obj[prop] && !obj[prop].prototype) {
        ownProps.push(prop);
      }
    } catch (e) {}
  }

  var traverseObj = Object.getPrototypeOf(obj);

  while (traverseObj) {
    props = Object.getOwnPropertyNames(traverseObj);
    for (i = 0; i < props.length; i++) {
      ownProps.push(props[i]);
    }
    traverseObj = Object.getPrototypeOf(traverseObj);
  }

  return ownProps;
};

/**
 * Sends the supplied message to __WB_top_frame
 * @param {*} message
 * @param {boolean} [skipTopCheck]
 */
Wombat.prototype.sendTopMessage = function(message, skipTopCheck, win) {
  win = win || this.$wbwindow;
  if (!win.__WB_top_frame) return;
  if (!skipTopCheck && win != win.__WB_replay_top) {
    return;
  }
  win.__WB_top_frame.postMessage(message, this.wb_info.top_host);
};

/**
 * Notifies __WB_top_frame of an history update
 * @param {?string} url
 * @param {?string} title
 */
Wombat.prototype.sendHistoryUpdate = function(url, title, win) {
  this.sendTopMessage(
    {
      url: url,
      ts: this.wb_info.timestamp,
      request_ts: this.wb_info.request_ts,
      is_live: this.wb_info.is_live,
      title: title,
      wb_type: 'replace-url'
    },
    false,
    win
  );
};

/**
 * Updates the real location object with the results of rewriting the supplied URL
 * @param {?string} reqHref
 * @param {string} origHref
 * @param {Location} actualLocation
 */
Wombat.prototype.updateLocation = function(reqHref, origHref, actualLocation) {
  if (!reqHref || reqHref === origHref) return;

  var ext_orig = this.extractOriginalURL(origHref);
  var ext_req = this.extractOriginalURL(reqHref);

  if (!ext_orig || ext_orig === ext_req) return;

  var final_href = this.rewriteUrl(reqHref);

  console.log(actualLocation.href + ' -> ' + final_href);

  actualLocation.href = final_href;
};

/**
 * Updates the real location with a change
 * @param {*} wombatLoc
 * @param {boolean} isTop
 */
Wombat.prototype.checkLocationChange = function(wombatLoc, isTop) {
  var locType = typeof wombatLoc;

  var actual_location = isTop
    ? this.$wbwindow.__WB_replay_top.location
    : this.$wbwindow.location;

  // String has been assigned to location, so assign it
  if (locType === 'string') {
    this.updateLocation(wombatLoc, actual_location.href, actual_location);
  } else if (locType === 'object') {
    this.updateLocation(wombatLoc.href, wombatLoc._orig_href, actual_location);
  }
};

/**
 * Checks for a location change, either this browser context or top and updates
 * accordingly
 * @return {boolean}
 */
Wombat.prototype.checkAllLocations = function() {
  if (this.wb_wombat_updating) {
    return false;
  }

  this.wb_wombat_updating = true;

  this.checkLocationChange(this.$wbwindow.WB_wombat_location, false);

  // Only check top if its a different $wbwindow
  if (
    this.$wbwindow.WB_wombat_location !=
    this.$wbwindow.__WB_replay_top.WB_wombat_location
  ) {
    this.checkLocationChange(
      this.$wbwindow.__WB_replay_top.WB_wombat_location,
      true
    );
  }

  this.wb_wombat_updating = false;
};

/**
 * Returns the Object the Proxy was proxying if it exists otherwise
 * the original object
 * @param {*} source
 * @return {?Object}
 */
Wombat.prototype.proxyToObj = function(source) {
  if (source) {
    try {
      var proxyRealObj = source.__WBProxyRealObj__;
      if (proxyRealObj) return proxyRealObj;
    } catch (e) {}
  }
  return source;
};

/**
 * Returns the Proxy object for the supplied Object if it exists otherwise
 * the original object
 * @param {?Object} obj
 * @return {Proxy|?Object}
 */
Wombat.prototype.objToProxy = function(obj) {
  if (obj) {
    try {
      var maybeWbProxy = obj._WB_wombat_obj_proxy;
      if (maybeWbProxy) return maybeWbProxy;
    } catch (e) {}
  }
  return obj;
};

/**
 * Returns the value of supplied object that is being Proxied
 * @param {*} obj
 * @param {*} prop
 * @param {Array<string>} ownProps
 * @param {Object} fnCache
 * @return {*}
 */
Wombat.prototype.defaultProxyGet = function(obj, prop, ownProps, fnCache) {
  switch (prop) {
    case '__WBProxyRealObj__':
      return obj;
    case 'location':
    case 'WB_wombat_location':
      return obj.WB_wombat_location;
    case '_WB_wombat_obj_proxy':
      return obj._WB_wombat_obj_proxy;
    case '__WB_pmw':
    case this.WB_ASSIGN_FUNC:
    case this.WB_CHECK_THIS_FUNC:
      return obj[prop];

    case 'origin':
      return obj.WB_wombat_location.origin;

    case 'constructor':
      // allow tests that check constructor name/equality to work
      // you can't create a new instance of window, document or location using the constructors
      return obj.constructor;
  }
  var retVal = Reflect.get(obj, prop);
  var propDesc = Object.getOwnPropertyDescriptor(obj, prop);

  // Frozen own data properties must be returned as-is to satisfy Proxy invariants.
  if (
    propDesc !== undefined && // If it's an own property, and
    'value' in propDesc && // is a data property, and
    propDesc.writable === false && // is non-writable, and
    propDesc.configurable === false // is non-configurable
  ) {
    return retVal;
  }

  var type = typeof retVal;

  if (type === 'string' && retVal) {
    var asNum = parseInt(prop);

    if (retVal && !isNaN(asNum)) {
      // frames array access
      try {
        this.initNewWindowWombat(retVal);
        return retVal._WB_wombat_obj_proxy;
      } catch (e) {}
    }
  } else if (type === 'function' && ownProps.indexOf(prop) !== -1) {
    // certain sites (e.g. facebook) are applying polyfills to native functions
    // treating the polyfill as a native function [fn.bind(obj)] causes incorrect execution of the polyfill
    // also depending on the site, the site can detect we "tampered" with the polyfill by binding it to obj
    // to avoid these situations, we do not bind the returned fn if we detect they were polyfilled
    switch (prop) {
      case 'requestAnimationFrame':
      case 'cancelAnimationFrame': {
        if (!this.isNativeFunction(retVal)) {
          return retVal;
        }
        break;
      }

      case 'eval':
        if (this.isNativeFunction(retVal)) {
          return this.wrappedEval(retVal);
        }
        break;
    }
    // due to specific use cases involving native functions
    // we must return the
    var cachedFN = fnCache[prop];
    if (!cachedFN || cachedFN.original !== retVal) {
      const boundFn = retVal.bind(obj);
      for (const ownProp of Object.getOwnPropertyNames(retVal)) {
        if (!this.SKIP_OWN_FUNC_PROPS.includes(ownProp)) {
          try {
            boundFn[ownProp] = retVal[ownProp];
          } catch (e) {
            // ignore
          }
        }
      }
      fnCache[prop] = {
        original: retVal,
        boundFn
      };
      return boundFn;
    }
    return cachedFN.boundFn;
  } else if (type === 'object' && retVal && retVal._WB_wombat_obj_proxy) {
    if (retVal instanceof this.WBWindow) {
      this.initNewWindowWombat(retVal);
    }
    return retVal._WB_wombat_obj_proxy;
  }

  return retVal;
};

/**
 * Set the location properties for either an instance of WombatLocation
 * or an anchor tag
 * @param {HTMLAnchorElement|WombatLocation} loc
 * @param {string} originalURL
 */
Wombat.prototype.setLoc = function(loc, originalURL) {
  var parser = this.makeParser(originalURL, loc.ownerDocument);

  loc._orig_href = originalURL;
  loc._parser = parser;

  var href = parser.href;
  loc._hash = parser.hash;

  loc._href = href;

  loc._host = parser.host;
  loc._hostname = parser.hostname;

  if (parser.origin) {
    loc._origin = parser.host ? parser.origin : 'null';
  } else {
    loc._origin =
      parser.protocol +
      '//' +
      parser.hostname +
      (parser.port ? ':' + parser.port : '');
  }

  loc._pathname = parser.pathname;
  loc._port = parser.port;
  // this.protocol = parser.protocol;
  loc._protocol = parser.protocol;
  loc._search = parser.search;

  if (!Object.defineProperty) {
    loc.href = href;
    loc.hash = parser.hash;

    loc.host = loc._host;
    loc.hostname = loc._hostname;
    loc.origin = loc._origin;
    loc.pathname = loc._pathname;
    loc.port = loc._port;
    loc.protocol = loc._protocol;
    loc.search = loc._search;
  }
};

/**
 * Returns a function for retrieving some property on an instance of either
 * WombatLocation or an anchor tag
 * @param {string} prop
 * @param {function(): string} origGetter
 * @return {function(): string}
 */
Wombat.prototype.makeGetLocProp = function(prop, origGetter) {
  var wombat = this;
  return function newGetLocProp() {
    if (this._no_rewrite) return origGetter.call(this, prop);

    if (prop === 'maybeHref') {
      prop = 'href';
    }

    var curr_orig_href = origGetter.call(this, 'href');

    if (prop === 'href') {
      return wombat.extractOriginalURL(curr_orig_href);
    }

    if (prop === 'ancestorOrigins') {
      return [];
    }

    if (this._orig_href !== curr_orig_href) {
      wombat.setLoc(this, curr_orig_href);
    }
    return this['_' + prop];
  };
};

/**
 * Returns a function for setting some property on an instance of either
 * WombatLocation or an anchor tag
 * @param {string} prop
 * @param {function (value: *): *} origSetter
 * @param {function(): *} origGetter
 * @return {function (value: *): *}
 */
Wombat.prototype.makeSetLocProp = function(prop, origSetter, origGetter) {
  var wombat = this;
  return function newSetLocProp(value) {
    if (this._no_rewrite) {
      return origSetter.call(this, prop, value);
    }
    if (prop === 'maybeHref') {
      // probably not a location assignment, so just return
      // will be passed through automatically
      if (typeof value !== 'string') {
        return value;
      }
      prop = 'href';
    }
    if (this['_' + prop] === value) return;

    this['_' + prop] = value;

    var href = origGetter.call(this);
    var parser = wombat.makeParser(href, this.ownerDocument);

    var rel = false;

    // Special case for assigning href to a relative path
    if (prop === 'href' && typeof value === 'string') {
      if (value && parser instanceof wombat.URL) {
        try {
          value = new wombat.URL(value, parser).href;
        } catch (e) {
          console.warn('Error resolving URL', e);
        }
      } else if (value) {
        if (value[0] === '.' || value[0] === '#') {
          value = wombat.resolveRelUrl(value, this.ownerDocument);
        } else if (value[0] === '/') {
          if (value.length > 1 && value[1] === '/') {
            value = parser.protocol + value;
          } else {
            rel = true;
            value = WB_wombat_location.origin + value;
          }
        }
      }
    }

    try {
      parser[prop] = value;
    } catch (e) {
      console.log('Error setting ' + prop + ' = ' + value);
    }

    if (prop === 'hash') {
      value = parser[prop];
      origSetter.call(this, 'hash', value);
    } else {
      rel = rel || value === parser.pathname;
      value = wombat.rewriteUrl(parser.href, rel);
      origSetter.call(this, 'href', value);
    }
  };
};

/**
 * Function used for rewriting URL's contained in CSS style definitions
 * @param {Object} match
 * @param {string} n1
 * @param {string} n2
 * @param {string} n3
 * @param {number} offset
 * @param {string} string
 * @return {string}
 */
Wombat.prototype.styleReplacer = function(match, n1, n2, n3, offset, string) {
  return n1 + this.rewriteUrl(n2) + n3;
};

/**
 * Due to the fact that we override specific DOM constructors, e.g. Worker,
 * the normal TypeErrors are not thrown if the pre-conditions for those
 * constructors are not met.
 *
 * Code that performs polyfills or browser feature detection based
 * on those TypeErrors will not work as expected if we do not perform
 * those checks ourselves (Note we use Chrome's error messages)
 *
 * This function checks for those pre-conditions and throws an TypeError
 * with the appropriate message if a pre-condition is not met
 *  - `this` instanceof Window is false (requires new)
 *  - supplied required arguments
 *
 * @param {Object} thisObj
 * @param {string} what
 * @param {Object} [args]
 * @param {number} [numRequiredArgs]
 */
Wombat.prototype.domConstructorErrorChecker = function(
  thisObj,
  what,
  args,
  numRequiredArgs
) {
  var needArgs = typeof numRequiredArgs === 'number' ? numRequiredArgs : 1;
  var errorMsg;
  if (thisObj instanceof this.WBWindow) {
    errorMsg =
      "Failed to construct '" +
      what +
      "': Please use the 'new' operator, this DOM object constructor cannot be called as a function.";
  } else if (args && args.length < needArgs) {
    errorMsg =
      "Failed to construct '" +
      what +
      "': " +
      needArgs +
      ' argument required, but only 0 present.';
  }
  if (errorMsg) {
    throw new TypeError(errorMsg);
  }
};

/**
 * Rewrites the arguments supplied to an function of the Node interface
 * @param {Object} fnThis
 * @param {function} originalFn
 * @param {Node} newNode
 * @param {Node} [oldNode]
 */
Wombat.prototype.rewriteNodeFuncArgs = function(
  fnThis,
  originalFn,
  newNode,
  oldNode
) {
  if (newNode) {
    switch (newNode.nodeType) {
      case Node.ELEMENT_NODE:
        this.rewriteElemComplete(newNode);
        break;
      case Node.TEXT_NODE:
        // newNode is the new child of fnThis (the parent node)
        if (
          fnThis.tagName === 'STYLE' ||
          (newNode.parentNode && newNode.parentNode.tagName === 'STYLE')
        ) {
          newNode.textContent = this.rewriteStyle(newNode.textContent);
        }
        break;
      case Node.DOCUMENT_FRAGMENT_NODE:
        this.recurseRewriteElem(newNode);
        break;
    }
  }
  var created = originalFn.call(fnThis, newNode, oldNode);
  if (created && created.tagName === 'IFRAME') {
    const currentAllow = created.allow ? `; ${created.allow}` : '';
    created.allow = `autoplay 'self'; fullscreen 'self'${currentAllow}`;

    this.initIframeWombat(created);
  }
  return created;
};

/**
 * Mini url rewriter specifically for rewriting web sockets
 * @param {?string} originalURL
 * @return {string}
 */
Wombat.prototype.rewriteWSURL = function(originalURL) {
  // If undefined, just return it
  if (!originalURL) return originalURL;

  var urltype_ = typeof originalURL;
  var url = originalURL;

  // If object, use toString
  if (urltype_ === 'object') {
    url = originalURL.toString();
  } else if (urltype_ !== 'string') {
    return originalURL;
  }

  // empty string check
  if (!url) return url;

  var wsScheme = 'ws://';
  var wssScheme = 'wss://';

  // proxy mode: If no wb_replay_prefix, only rewrite scheme
  if (this.wb_is_proxy) {
    if (
      this.wb_orig_scheme === this.HTTP_PREFIX &&
      this.startsWith(url, wssScheme)
    ) {
      return wsScheme + url.substr(wssScheme.length);
    } else if (
      this.wb_orig_scheme === this.HTTPS_PREFIX &&
      this.startsWith(url, wsScheme)
    ) {
      return wssScheme + url.substr(wsScheme.length);
    } else {
      return url;
    }
  }

  var wbSecure = this.wb_abs_prefix.indexOf(this.HTTPS_PREFIX) === 0;
  var wbPrefix = this.wb_abs_prefix.replace(
    wbSecure ? this.HTTPS_PREFIX : this.HTTP_PREFIX,
    wbSecure ? wssScheme : wsScheme
  );
  wbPrefix += this.wb_info.wombat_ts + 'ws_';
  if (url[url.length - 1] !== '/') {
    wbPrefix += '/';
  }
  return wbPrefix + url.replace('WB_wombat_', '');
};

/**
 * Rewrites the supplied URL returning the rewritten URL
 * @param {?string} originalURL
 * @param {?boolean} [useRel]
 * @param {?string} [mod]
 * @param {?Document} [doc]
 * @return {?string}
 * @private
 */
Wombat.prototype.rewriteUrl_ = function(originalURL, useRel, mod, doc) {
  // If undefined, just return it
  if (!originalURL) return originalURL;

  var urltype_ = typeof originalURL;
  var url;

  // If object, use toString
  if (urltype_ === 'object') {
    url = originalURL.toString();
  } else if (urltype_ !== 'string') {
    return originalURL;
  } else {
    url = originalURL.trim();
  }

  // empty string check
  if (!url) return url;

  // proxy mode: If no wb_replay_prefix, only rewrite scheme
  if (this.wb_is_proxy) {
    if (
      this.wb_orig_scheme === this.HTTP_PREFIX &&
      this.startsWith(url, this.HTTPS_PREFIX)
    ) {
      return this.HTTP_PREFIX + url.substr(this.HTTPS_PREFIX.length);
    } else if (
      this.wb_orig_scheme === this.HTTPS_PREFIX &&
      this.startsWith(url, this.HTTP_PREFIX)
    ) {
      return this.HTTPS_PREFIX + url.substr(this.HTTP_PREFIX.length);
    } else {
      return url;
    }
  }

  // just in case _wombat reference made it into url!
  url = url.replace('WB_wombat_', '');

  if (mod === 'if_' && this.wb_info.isSW && this.startsWith(url, 'blob:')) {
    return this.wb_info.prefix + this.wb_info.request_ts + 'if_/' + url;
  }

  // ignore anchors, about, data
  if (this.startsWithOneOf(url.toLowerCase(), this.IGNORE_PREFIXES)) {
    return url;
  }

  // OPTS: additional ignore prefixes
  if (
    this.wb_opts.no_rewrite_prefixes &&
    this.startsWithOneOf(url, this.wb_opts.no_rewrite_prefixes)
  ) {
    return url;
  }

  // If starts with prefix, no rewriting needed
  // Only check replay prefix (no date) as date may be different for each
  // capture

  // if scheme relative, prepend current scheme
  var check_url;

  if (url.indexOf('//') === 0) {
    check_url = this.origProtocol + url;
  } else {
    check_url = url;
  }

  //var originalLoc = this.$wbwindow.location;
  if (
    this.startsWith(check_url, this.wb_abs_prefix) ||
    this.startsWith(check_url, this.wb_rel_prefix)
  ) {
    return url;
  }

  // A special case where the port somehow gets dropped
  // Check for this and add it back in, eg http://localhost/path/ -> http://localhost:8080/path/
  if (
    this.origHost !== this.origHostname &&
    this.startsWith(url, this.origProtocol + '//' + this.origHostname + '/')
  ) {
    return url.replace(
      '/' + this.origHostname + '/',
      '/' + this.origHost + '/'
    );
  }

  // If server relative url, add prefix and original host
  if (url.charAt(0) === '/' && !this.startsWith(url, this.REL_PREFIX)) {
    // Already a relative url, don't make any changes!
    if (
      this.wb_capture_date_part &&
      url.indexOf(this.wb_capture_date_part) >= 0
    ) {
      return url;
    }

    // relative collection
    if (url.indexOf(this.wb_rel_prefix) === 0 && url.indexOf('http') > 1) {
      var scheme_sep = url.indexOf(':/');
      if (scheme_sep > 0 && url[scheme_sep + 2] !== '/') {
        return (
          url.substring(0, scheme_sep + 2) + '/' + url.substring(scheme_sep + 2)
        );
      }
      return url;
    }

    return this.getFinalUrl(true, mod, this.wb_orig_origin + url);
  }

  // Use a parser
  if (url.charAt(0) === '.') {
    url = this.resolveRelUrl(url, doc);
  }

  // If full url starting with http://, https:// or //
  // add rewrite prefix, we convert to lower case for this check
  // due to the fact that the URL's scheme could be HTTP(S) LUL
  var prefix = this.startsWithOneOf(url.toLowerCase(), this.VALID_PREFIXES);

  if (prefix) {
    //var orig_host = this.$wbwindow.__WB_replay_top.location.host;
    //var orig_protocol = this.$wbwindow.__WB_replay_top.location.protocol;
    var orig_host = this.replayTopHost;
    var orig_protocol = this.replayTopProtocol;

    var prefix_host = prefix + orig_host + '/';

    // if already rewritten url, must still check scheme
    if (this.startsWith(url, prefix_host)) {
      if (this.startsWith(url, this.wb_replay_prefix)) {
        return url;
      }

      var curr_scheme = orig_protocol + '//';
      var path = url.substring(prefix_host.length);
      var rebuild = false;

      if (path.indexOf(this.wb_rel_prefix) < 0 && url.indexOf('/static/') < 0) {
        path = this.getFinalUrl(
          true,
          mod,
          WB_wombat_location.origin + '/' + path
        );
        rebuild = true;
      }

      // replace scheme to ensure using the correct server scheme
      // if (starts_with(url, wb_orig_scheme) && (wb_orig_scheme != curr_scheme)) {
      if (prefix !== curr_scheme && prefix !== this.REL_PREFIX) {
        rebuild = true;
      }

      if (rebuild) {
        if (!useRel) {
          url = curr_scheme + orig_host;
        } else {
          url = '';
        }
        if (path && path[0] !== '/') {
          url += '/';
        }
        url += path;
      }

      return url;
    }
    return this.getFinalUrl(useRel, mod, url);
  }
  // Check for common bad prefixes and remove them
  prefix = this.startsWithOneOf(url, this.BAD_PREFIXES);

  if (prefix) {
    return this.getFinalUrl(useRel, mod, this.extractOriginalURL(url));
  }

  // May or may not be a hostname, call function to determine
  // If it is, add the prefix and make sure port is removed
  //if (this.isHostUrl(url) && !this.startsWith(url, originalLoc.host + '/')) {
  //  return this.getFinalUrl(useRel, mod, this.wb_orig_scheme + url);
  //}

  return url;
};

/**
 * Rewrites the supplied URL returning the rewritten URL.
 * If wombat is in debug mode the rewrite is logged to the console
 * @param {*} url
 * @param {?boolean} [useRel]
 * @param {?string} [mod]
 * @param {?Document} [doc]
 * @return {?string}
 */
Wombat.prototype.rewriteUrl = function(url, useRel, mod, doc) {
  var rewritten;
  if (this.wb_info.rewrite_function) {
    rewritten = this.wb_info.rewrite_function(url, useRel, mod, doc);
  } else {
    rewritten = this.rewriteUrl_(url, useRel, mod, doc);
  }
  if (this.debug_rw) {
    if (url !== rewritten) {
      console.log('REWRITE: ' + url + ' -> ' + rewritten);
    } else {
      console.log('NOT REWRITTEN ' + url);
    }
  }
  return rewritten;
};

/**
 * Rewrites the value of the supplied elements attribute returning its rewritten value.
 * Used by {@link newAttrObjGetSet} and {@link rewriteAttr}
 *
 * @param {Element} elem
 * @param {string} name
 * @param {*} value
 * @param {boolean} [absUrlOnly]
 * @return {*}
 */
Wombat.prototype.performAttributeRewrite = function(
  elem,
  name,
  value,
  ownerDoc,
  absUrlOnly
) {
  switch (name) {
    // inner and outer HTML are for the overrides applied by newAttrObjGetSet
    case 'innerHTML':
    case 'outerHTML':
      return this.rewriteHtml(value);
    case 'filter': // for svg filter attribute which is url(...)
      return this.rewriteInlineStyle(value);
    case 'style':
      return this.rewriteStyle(value);
    case 'srcset':
      return this.rewriteSrcset(value, elem);
  }
  // Only rewrite if absolute url
  if (absUrlOnly && !this.startsWithOneOf(value, this.VALID_PREFIXES)) {
    return value;
  }
  var mod = this.rwModForElement(elem, name);
  if (
    elem &&
    this.wbUseAFWorker &&
    this.WBAutoFetchWorker &&
    this.isSavedDataSrcSrcset(elem)
  ) {
    this.WBAutoFetchWorker.preserveDataSrcset(elem);
  }
  var result = this.rewriteUrl(value, false, mod, ownerDoc);
  if (mod === 'esm_' && result && result.indexOf('esm_/') < 0) {
    // replace current modifier with esm_ if already rewritten
    result = result.replace(this.REPLACE_MOD, '$1esm_');
  }
  return result;
};

/**
 * Rewrites an element attribute's value
 * @param {Element} elem
 * @param {string} name
 * @param {boolean} [absUrlOnly]
 * @return {boolean}
 */
Wombat.prototype.rewriteAttr = function(elem, name, absUrlOnly) {
  var changed = false;
  if (
    !elem ||
    !elem.getAttribute ||
    elem._no_rewrite ||
    elem['_' + name] ||
    (elem.tagName && elem.tagName.indexOf('-') > 0)
  ) {
    return changed;
  }

  var value = this.wb_getAttribute.call(this.proxyToObj(elem), name);

  if (!value || this.startsWith(value, 'javascript:')) return changed;

  var new_value = this.performAttributeRewrite(
    elem,
    name,
    value,
    elem.ownerDocument,
    absUrlOnly
  );

  if (new_value !== value) {
    this.removeWBOSRC(elem, name);
    this.wb_setAttribute.call(elem, name, new_value);
    changed = true;
  }

  return changed;
};

/**
 * {@link rewriteStyle} wrapped in a try catch
 * @param {string|Object} style
 * @return {string|Object|null}
 */
Wombat.prototype.noExceptRewriteStyle = function(style) {
  try {
    return this.rewriteStyle(style);
  } catch (e) {
    return style;
  }
};

/**
 * Rewrites the supplied CSS style definitions
 * @param {string|Object} style
 * @return {string|Object|null}
 */
Wombat.prototype.rewriteStyle = function(style) {
  if (!style) return style;

  var value = style;
  if (typeof style === 'object') {
    value = style.toString();
  }

  if (typeof value === 'string') {
    return value
      .replace(this.STYLE_REGEX, this.styleReplacer)
      .replace(this.IMPORT_REGEX, this.styleReplacer)
      .replace(this.no_wombatRe, '');
  }

  return value;
};

/**
 * Rewrites the supplied srcset string returning the rewritten results.
 * If the element is one the srcset values are auto-fetched they are sent
 * to the backing auto-fetch worker
 * @param {string} value
 * @param {Element} elem
 * @return {string}
 */
Wombat.prototype.rewriteSrcset = function(value, elem) {
  if (!value) return '';
  if (typeof value !== 'string') {
    value = value.toString();
  }

  var split = value.split(this.srcsetRe);
  var values = [];
  var mod = this.rwModForElement(elem, 'srcset');
  for (var i = 0; i < split.length; i++) {
    // Filter removes non-truthy values like null, undefined, and ""
    var v = split[i];
    if (v) {
      var parts = v.trim().split(' ');
      parts[0] = this.rewriteUrl(parts[0], true, mod);
      values.push(parts.join(' '));
    }
  }

  if (
    this.wbUseAFWorker &&
    this.WBAutoFetchWorker &&
    this.isSavedSrcSrcset(elem)
  ) {
    // send post split values to preservation worker
    this.WBAutoFetchWorker.preserveSrcset(
      values,
      this.WBAutoFetchWorker.rwMod(elem)
    );
  }

  return values.join(', ');
};

/**
 * Rewrites the URL supplied to the setter of an (i)frame's src attribute
 * @param {Element} elem
 * @param {string} attrName
 * @return {boolean}
 */
Wombat.prototype.rewriteFrameSrc = function(elem, attrName) {
  var value = this.wb_getAttribute.call(elem, attrName);
  var new_value;

  // special case for rewriting javascript: urls that contain WB_wombat_
  // must insert _wombat init first!
  if (this.startsWith(value, 'javascript:')) {
    if (value.indexOf('WB_wombat_') >= 0) {
      var JS = 'javascript:';
      new_value =
        JS +
        'window.parent._wb_wombat.initNewWindowWombat(window);' +
        value.substr(JS.length);
    }
  }

  if (!new_value) {
    new_value = this.rewriteUrl(
      value,
      false,
      this.rwModForElement(elem, attrName)
    );
  }

  if (new_value !== value) {
    this.wb_setAttribute.call(elem, attrName, new_value);
    return true;
  }

  return false;
};

/**
 * Rewrites either the URL contained in the src attribute or the text contents
 * of the supplied script element. Returns T/F indicating if a rewrite occurred
 * @param elem
 * @return {boolean}
 */
Wombat.prototype.rewriteScript = function(elem) {
  if (elem.hasAttribute('src') || !elem.textContent || !this.$wbwindow.Proxy) {
    return this.rewriteAttr(elem, 'src');
  }
  if (this.skipWrapScriptBasedOnType(elem.type)) return false;
  var text = elem.textContent.trim();
  var excludes = [];
  if (this.skipWrapScriptTextBasedOnText(text, excludes)) return false;
  elem.textContent = this.wrapScriptTextJsProxy(text, excludes);
  if (this.wb_info.injectDocClose && elem.textContent.trim().length) {
    elem.textContent += ';document.close();';
  }
  return true;
};

/**
 * Rewrites the supplied SVG element returning T/F indicating if a rewrite occurred
 * @param {SVGElement} elem
 * @return {boolean}
 */
Wombat.prototype.rewriteSVGElem = function(elem) {
  var changed = this.rewriteAttr(elem, 'filter');
  changed = this.rewriteAttr(elem, 'style') || changed;
  // xlink:href is deprecated since SVG 2 in favor of href
  // https://developer.mozilla.org/en-US/docs/Web/SVG/Attribute/xlink:href
  changed = this.rewriteAttr(elem, 'xlink:href') || changed;
  changed = this.rewriteAttr(elem, 'href') || changed;
  changed = this.rewriteAttr(elem, 'src') || changed;
  return changed;
};

/**
 * Rewrites the supplied element returning T/F indicating if a rewrite occurred
 * @param {Element|Node} elem - The element to be rewritten
 * @return {boolean}
 */
Wombat.prototype.rewriteElem = function(elem) {
  var changed = false;
  if (!elem) return changed;

  const rewriteObjectEmbed = isEmbed => {
    if (
      this.wb_info.isSW &&
      elem.parentElement &&
      // check for nested embed in object, avoid extra rewrite
      elem.parentElement.tagName !== 'IFRAME' &&
      elem.parentElement.tagName !== 'IMG'
    ) {
      var altElemName;

      let addSandbox = false;
      const type = elem.getAttribute('type') || '';

      if (type === 'application/pdf') {
        altElemName = 'IFRAME';
      } else if (
        type === 'image/svg+xml' ||
        (isEmbed && type.startsWith('image/'))
      ) {
        altElemName = 'IMG';
      } else if (isEmbed && !type.startsWith('application/')) {
        altElemName = 'IFRAME';
        addSandbox = true;
      }

      if (altElemName) {
        var newElem = this.$wbwindow.document.createElement(altElemName);
        for (var i = 0; i < elem.attributes.length; i++) {
          var attr = elem.attributes[i];
          var name = attr.name;
          if (name === 'data') {
            name = 'src';
          }
          this.wb_setAttribute.call(newElem, name, attr.value);
        }
        if (altElemName === 'IFRAME') {
          this.wb_setAttribute.call(newElem, 'style', 'border: none');
          if (addSandbox) {
            this.wb_setAttribute.call(
              newElem,
              'sandbox',
              'allow-same-origin allow-scripts'
            );
          }
        }

        elem.parentElement.replaceChild(newElem, elem);
        return true;
      }
    }
    return false;
  };

  if (elem instanceof SVGElement) {
    changed = this.rewriteSVGElem(elem);
  } else {
    switch (elem.tagName) {
      case 'META':
        var maybeCSP = this.wb_getAttribute.call(elem, 'http-equiv');
        if (maybeCSP && maybeCSP.toLowerCase() === 'content-security-policy') {
          this.wb_setAttribute.call(elem, 'http-equiv', '_' + maybeCSP);
          changed = true;
        }
        break;
      case 'STYLE':
        var new_content = this.rewriteStyle(elem.textContent);
        if (elem.textContent !== new_content) {
          elem.textContent = new_content;
          changed = true;
          if (
            this.wbUseAFWorker &&
            this.WBAutoFetchWorker &&
            elem.sheet != null
          ) {
            // we have a stylesheet so lets be nice to UI thread
            // and defer extraction
            this.WBAutoFetchWorker.deferredSheetExtraction(elem.sheet);
          }
        }
        break;
      case 'LINK':
        changed = this.rewriteAttr(elem, 'href');
        if (this.wbUseAFWorker && elem.rel === 'stylesheet') {
          // we can only check link[rel='stylesheet'] when it loads
          this._addEventListener(
            elem,
            'load',
            this.utilFns.wbSheetMediaQChecker
          );
        }
        break;
      case 'IMG':
        changed = this.rewriteAttr(elem, 'src');
        changed = this.rewriteAttr(elem, 'srcset') || changed;
        changed = this.rewriteAttr(elem, 'style') || changed;
        if (
          this.wbUseAFWorker &&
          this.WBAutoFetchWorker &&
          elem.dataset.srcset
        ) {
          this.WBAutoFetchWorker.preserveDataSrcset(elem);
        }
        break;
      case 'OBJECT':
        changed = rewriteObjectEmbed(false);
        changed = this.rewriteAttr(elem, 'data', true);
        changed = this.rewriteAttr(elem, 'style') || changed;
        break;
      case 'EMBED':
        changed = rewriteObjectEmbed(true);
        changed = this.rewriteAttr(elem, 'style') || changed;
        break;

      case 'FORM':
        changed = this.rewriteAttr(elem, 'poster');
        changed = this.rewriteAttr(elem, 'action') || changed;
        changed = this.rewriteAttr(elem, 'style') || changed;
        break;
      case 'IFRAME':
        changed = this.rewriteFrameSrc(elem, 'src');
        if (this.wb_info.isSW && !changed) {
          var srcdoc = elem.getAttribute('srcdoc');
          if (elem.hasAttribute('srcdoc')) {
            elem.removeAttribute('srcdoc');
          }
          if (srcdoc) {
            this.blobUrlForIframe(elem, srcdoc);
          } else {
            var src = elem.getAttribute('src');
            if (!src || src === 'about:blank') {
              if (!src) {
                elem.__WB_blank = true;
              }
              elem.src =
                this.wb_info.prefix +
                this.wb_info.request_ts +
                'mp_/about:blank';
            }
          }
        }
        changed = this.rewriteAttr(elem, 'style') || changed;
        break;
      case 'FRAME':
        changed = this.rewriteFrameSrc(elem, 'src');
        changed = this.rewriteAttr(elem, 'style') || changed;
        break;
      case 'SCRIPT':
        changed = this.rewriteScript(elem);
        break;
      case 'A':
        changed = this.rewriteAttr(elem, 'href') || changed;
        changed = this.rewriteAttr(elem, 'style') || changed;
        if (elem.hasAttribute('target')) {
          var newTarget = this.rewriteAttrTarget(elem.target);
          if (newTarget !== elem.target) {
            elem.target = newTarget;
            changed = true;
          }
        }
        break;

      default: {
        changed = this.rewriteAttr(elem, 'src');
        changed = this.rewriteAttr(elem, 'srcset') || changed;
        changed = this.rewriteAttr(elem, 'href') || changed;
        changed = this.rewriteAttr(elem, 'style') || changed;
        changed = this.rewriteAttr(elem, 'poster') || changed;
        // for old html
        changed = this.rewriteAttr(elem, 'background') || changed;
        break;
      }
    }
  }

  if (elem.hasAttribute && elem.removeAttribute && !elem._no_rewrite) {
    if (elem.hasAttribute('crossorigin')) {
      elem.removeAttribute('crossorigin');
      changed = true;
    }

    if (elem.hasAttribute('integrity')) {
      elem.removeAttribute('integrity');
      changed = true;
    }
  }
  return changed;
};

/**
 * Rewrites all the children and there descendants of the supplied Node
 * returning T/F if a rewrite occurred
 * @param {Node} curr
 * @return {boolean}
 */
Wombat.prototype.recurseRewriteElem = function(curr) {
  if (!this.nodeHasChildren(curr)) return false;
  var changed = false;
  var rewriteQ = [curr.children || curr.childNodes];

  while (rewriteQ.length > 0) {
    var children = rewriteQ.shift();
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (child.nodeType === Node.ELEMENT_NODE) {
        changed = this.rewriteElem(child) || changed;
        if (this.nodeHasChildren(child)) {
          rewriteQ.push(child.children || child.childNodes);
        }
      }
    }
  }

  return changed;
};

/**
 * Rewrites the supplied element and all its children if any.
 * See {@link rewriteElem} and {@link recurseRewriteElem} for more details
 * @param {Node} elem
 * @return {boolean}
 */
Wombat.prototype.rewriteElemComplete = function(elem) {
  if (!elem) return false;
  var changed = this.rewriteElem(elem);
  var changedRecursively = this.recurseRewriteElem(elem);
  return changed || changedRecursively;
};

/**
 * Rewrites any elements found in the supplied arguments object returning
 * a new array containing the original contents of the supplied arguments
 * object after rewriting.
 * @param {Object} originalArguments
 * @return {Array<*>}
 */
Wombat.prototype.rewriteElementsInArguments = function(originalArguments) {
  var argArr = new Array(originalArguments.length);
  for (var i = 0; i < originalArguments.length; i++) {
    var argElem = originalArguments[i];
    if (argElem instanceof Node) {
      this.rewriteElemComplete(argElem);
      argArr[i] = argElem;
    } else if (typeof argElem === 'string') {
      argArr[i] = this.rewriteHtml(argElem);
    } else {
      argArr[i] = argElem;
    }
  }
  return argArr;
};

/**
 * Rewrites the supplied string containing HTML, if the supplied string
 * is full HTML (starts with <HTML, <DOCUMENT...) the string is rewritten
 * using {@link Wombat#rewriteHtmlFull}
 * @param {string} string
 * @param {boolean} [checkEndTag]
 * @return {?string}
 */
Wombat.prototype.rewriteHtml = function(string, checkEndTag) {
  if (!string) {
    return string;
  }
  var rwString = string;
  if (typeof string !== 'string') {
    rwString = string.toString();
  }

  if (this.write_buff) {
    rwString = this.write_buff + rwString;
    this.write_buff = '';
  }

  if (rwString.indexOf('<script') <= 0 && rwString.indexOf('WB_wombat_') >= 0) {
    // string = string.replace(/WB_wombat_/g, "");
    rwString = rwString.replace(/((id|class)=".*)WB_wombat_([^"]+)/, '$1$3');
  }

  if (
    !this.$wbwindow.HTMLTemplateElement ||
    this.FullHTMLRegex.test(rwString)
  ) {
    return this.rewriteHtmlFull(rwString, checkEndTag);
  }

  var inner_doc = new DOMParser().parseFromString(
    '<template>' + rwString + '</template>',
    'text/html'
  );

  if (
    !inner_doc ||
    !this.nodeHasChildren(inner_doc.head) ||
    !inner_doc.head.children[0].content
  ) {
    return rwString;
  }

  var template = inner_doc.head.children[0];
  template._no_rewrite = true;
  if (this.recurseRewriteElem(template.content)) {
    var new_html = template.innerHTML;
    if (checkEndTag) {
      var first_elem =
        template.content.children && template.content.children[0];
      if (first_elem) {
        var end_tag = '</' + first_elem.tagName.toLowerCase() + '>';
        // check if new_html has an extra ending tag while original did not
        // eg. <div>... rewritten to </div>, then we strip out the ending tag
        if (
          this.endsWith(new_html, end_tag) &&
          !this.endsWith(rwString.toLowerCase(), end_tag)
        ) {
          new_html = new_html.substring(0, new_html.length - end_tag.length);
          // similarly, check if original had extra ending tags that rewritten did not
          // eg. <a>...</a></div> rewritten to <a>...</a>, then we add the remaining </div>
          // currently only works with different tags
        } else if (
          new_html.trimEnd().endsWith(end_tag) &&
          !rwString.trimEnd().endsWith(end_tag)
        ) {
          var lastInx = rwString.lastIndexOf(end_tag);
          if (lastInx > 0) {
            new_html += rwString.slice(lastInx + end_tag.length);
          }
        }
      } else if (rwString[0] !== '<' || rwString[rwString.length - 1] !== '>') {
        this.write_buff += rwString;
        return undefined;
      }
    }
    return new_html;
  }

  return rwString;
};

/**
 * Rewrites the supplied string containing full HTML
 * @param {string} string
 * @param {boolean} [checkEndTag]
 * @return {?string}
 */
Wombat.prototype.rewriteHtmlFull = function(string, checkEndTag) {
  var inner_doc = new DOMParser().parseFromString(string, 'text/html');
  if (!inner_doc) return string;

  var changed = false;

  for (var i = 0; i < inner_doc.all.length; i++) {
    changed = this.rewriteElem(inner_doc.all[i]) || changed;
  }

  if (changed) {
    var new_html;
    // if original had <html> tag, add full document HTML
    if (string && string.indexOf('<html') >= 0) {
      inner_doc.documentElement._no_rewrite = true;
      new_html =
        this.reconstructDocType(inner_doc.doctype) +
        inner_doc.documentElement.outerHTML;
    } else {
      //
      inner_doc.head._no_rewrite = true;
      inner_doc.body._no_rewrite = true;
      // hasChildNodes includes text nodes
      var headHasKids = this.nodeHasChildren(inner_doc.head);
      var bodyHasKids = this.nodeHasChildren(inner_doc.body);
      new_html =
        (headHasKids ? inner_doc.head.outerHTML : '') +
        (bodyHasKids ? inner_doc.body.outerHTML : '');
      if (checkEndTag) {
        if (inner_doc.all.length > 3) {
          var end_tag = '</' + inner_doc.all[3].tagName.toLowerCase() + '>';
          if (
            this.endsWith(new_html, end_tag) &&
            !this.endsWith(string.toLowerCase(), end_tag)
          ) {
            new_html = new_html.substring(0, new_html.length - end_tag.length);
          }
        } else if (string[0] !== '<' || string[string.length - 1] !== '>') {
          this.write_buff += string;
          return;
        }
      }
      new_html = this.reconstructDocType(inner_doc.doctype) + new_html;
    }

    return new_html;
  }

  return string;
};

/**
 * Rewrites a CSS style string found in the style property of an element or
 * FontFace
 * @param {string} orig
 * @return {string}
 */
Wombat.prototype.rewriteInlineStyle = function(orig) {
  var decoded;

  try {
    decoded = decodeURIComponent(orig);
  } catch (e) {
    decoded = orig;
  }

  if (decoded !== orig) {
    var parts = this.rewriteStyle(decoded).split(',', 2);
    return parts[0] + ',' + encodeURIComponent(parts[1]);
  }

  return this.rewriteStyle(orig);
};

/**
 * Rewrites the supplied cookie
 * @param {string} cookie
 * @return {string}
 */
Wombat.prototype.rewriteCookie = function(cookie) {
  var wombat = this;
  var rwCookie = cookie
    .replace(this.wb_abs_prefix, '')
    .replace(this.wb_rel_prefix, '');
  rwCookie = rwCookie
    .replace(this.cookie_domain_regex, function(m, m1) {
      // rewrite domain
      var message = {
        domain: m1,
        cookie: rwCookie,
        wb_type: 'cookie'
      };

      // notify of cookie setting to allow server-side tracking
      wombat.sendTopMessage(message, true);

      // if no subdomain, eg. "localhost", just remove domain altogether
      if (
        wombat.$wbwindow.location.hostname.indexOf('.') >= 0 &&
        !wombat.IP_RX.test(wombat.$wbwindow.location.hostname)
      ) {
        return 'Domain=.' + wombat.$wbwindow.location.hostname;
      }
      return '';
    })
    .replace(this.cookie_path_regex, function(m, m1) {
      // rewrite path
      var rewritten = wombat.rewriteUrl(m1);

      if (rewritten.indexOf(wombat.wb_curr_host) === 0) {
        rewritten = rewritten.substring(wombat.wb_curr_host.length);
      }

      return 'Path=' + rewritten;
    });

  // rewrite secure, if needed
  if (wombat.$wbwindow.location.protocol !== 'https:') {
    rwCookie = rwCookie.replace('secure', '');
  }

  return rwCookie.replace(',|', ',');
};

/**
 * Rewrites the supplied web worker URL
 * @param {string} workerUrl
 * @return {string}
 */
Wombat.prototype.rewriteWorker = function(workerUrl, opts) {
  if (!workerUrl) return workerUrl;
  workerUrl = workerUrl.toString();
  var isBlob = workerUrl.indexOf('blob:') === 0;
  var isJS = workerUrl.indexOf('javascript:') === 0;
  var isModule = opts && opts.type === 'module';
  var mod = isModule ? 'wkrm_' : 'wkr_';
  if (!isBlob && !isJS) {
    if (this.startsWithOneOf(workerUrl, this.wb_prefixes)) {
      return workerUrl.replace(this.REPLACE_MOD, '$1' + mod);
    }
    if (
      !this.startsWithOneOf(workerUrl, this.VALID_PREFIXES) &&
      !this.startsWith(workerUrl, '/') &&
      !this.startsWithOneOf(workerUrl, this.BAD_PREFIXES)
    ) {
      // super relative url assets/js/xyz.js
      var rurl = this.resolveRelUrl(workerUrl, this.$wbwindow.document);
      return this.rewriteUrl(rurl, false, mod, this.$wbwindow.document);
    }
    return this.rewriteUrl(workerUrl, false, mod, this.$wbwindow.document);
  }

  var workerCode = isJS ? workerUrl.replace('javascript:', '') : null;
  if (isBlob) {
    // fetching only skipped if it was JS url
    var x = new XMLHttpRequest();
    // use sync ajax request to get the contents, remove postMessage() rewriting
    this.utilFns.XHRopen.call(x, 'GET', workerUrl, false);
    this.utilFns.XHRsend.call(x);
    workerCode = x.responseText
      .replace(this.workerBlobRe, '')
      // resolving blobs hit our sever side rewriting so we gotta
      // ensure we good
      .replace(this.rmCheckThisInjectRe, 'this');
  }

  if (this.wb_info.static_prefix || this.wb_info.ww_rw_script) {
    var originalURL = this.$wbwindow.document.baseURI;
    // if we are here we can must return blob so set makeBlob to true
    var ww_rw =
      this.wb_info.ww_rw_script ||
      this.wb_info.static_prefix + 'wombatWorkers.js';
    var rw =
      "(function() { self.importScripts('" +
      ww_rw +
      "'); new WBWombat({'prefix': '" +
      this.wb_abs_prefix +
      "', 'prefixMod': '" +
      this.wb_abs_prefix +
      "wkrf_/', 'originalURL': " +
      JSON.stringify(originalURL) +
      '}); })();';

    workerCode = rw + workerCode;
  }
  var blob = new Blob([workerCode], { type: 'application/javascript' });

  const url = this.URL.createObjectURL(blob);

  // a blob can not call importScripts in chromium extension,
  // instead serve the blob from the service worker
  if (this.isChromiumExtension && this.wb_info.isSW) {
    const blobIdUrl =
      url.slice(url.lastIndexOf('/') + 1) + '/' + this.wb_info.url;
    return (
      this.wb_info.prefix + this.wb_info.request_ts + 'id_/blob:' + blobIdUrl
    );
  }

  return url;
};

/**
 * Rewrite the arguments supplied to a function of the Text interface in order
 * to ensure CSS is rewritten when a text node is the child of the style tag
 * @param {Object} fnThis
 * @param {function} originalFn
 * @param {Object} argsObj
 */
Wombat.prototype.rewriteTextNodeFn = function(fnThis, originalFn, argsObj) {
  var deproxiedThis = this.proxyToObj(fnThis);
  var args;
  if (
    argsObj.length > 0 &&
    deproxiedThis.parentElement &&
    deproxiedThis.parentElement.tagName === 'STYLE'
  ) {
    // appendData(DOMString data); dataIndex = 0
    // insertData(unsigned long offset, DOMString data); dataIndex = 1
    // replaceData(unsigned long offset, unsigned long count, DOMString data); dataIndex = 2
    args = new Array(argsObj.length);
    var dataIndex = argsObj.length - 1;
    if (dataIndex === 2) {
      args[0] = argsObj[0];
      args[1] = argsObj[1];
    } else if (dataIndex === 1) {
      args[0] = argsObj[0];
    }
    args[dataIndex] = this.rewriteStyle(argsObj[dataIndex]);
  } else {
    args = argsObj;
  }
  if (originalFn.__WB_orig_apply) {
    return originalFn.__WB_orig_apply(deproxiedThis, args);
  }
  return originalFn.apply(deproxiedThis, args);
};

/**
 * Rewrite the arguments supplied to a function of the ChildNode interface
 * in order to ensure that elements are rewritten
 * @param {Object} fnThis
 * @param {function} originalFn
 * @param {Object} argsObj
 */
Wombat.prototype.rewriteChildNodeFn = function(fnThis, originalFn, argsObj) {
  var thisObj = this.proxyToObj(fnThis);
  if (argsObj.length === 0) return originalFn.call(thisObj);
  var newArgs = this.rewriteElementsInArguments(argsObj);
  if (originalFn.__WB_orig_apply) {
    return originalFn.__WB_orig_apply(thisObj, newArgs);
  }
  return originalFn.apply(thisObj, newArgs);
};

/**
 * Rewrites the arguments supplied to Element.[insertAdjacentElement, insertAdjacentHTML].
 * If rwHTML is true the rewrite performed is done by {@link rewriteHtml} other wise
 * {@link rewriteElemComplete}
 * @param {Object} fnThis
 * @param {function} originalFn
 * @param {number} position
 * @param {string|Node} textOrElem
 * @param {boolean} rwHTML
 * @return {*}
 */
Wombat.prototype.rewriteInsertAdjHTMLOrElemArgs = function(
  fnThis,
  originalFn,
  position,
  textOrElem,
  rwHTML
) {
  var fnThisObj = this.proxyToObj(fnThis);
  if (fnThisObj._no_rewrite) {
    return originalFn.call(fnThisObj, position, textOrElem);
  }
  if (rwHTML) {
    return originalFn.call(fnThisObj, position, this.rewriteHtml(textOrElem));
  }
  this.rewriteElemComplete(textOrElem);
  return originalFn.call(fnThisObj, position, textOrElem);
};

/**
 * Rewrites the arguments of either setTimeout or setInterval because
 * [setTimeout|setInterval]('document.location.href = "xyz.com"', time)
 * is legal and used
 * @param {Object} fnThis
 * @param {function} originalFn
 * @param {Object} argsObj
 * @return {*}
 */
Wombat.prototype.rewriteSetTimeoutInterval = function(
  fnThis,
  originalFn,
  argsObj
) {
  // strings are primitives with a prototype or __proto__ of String depending on the browser
  var rw = this.isString(argsObj[0]);
  // do not mess with the arguments object unless you want instant de-optimization
  var args = rw ? new Array(argsObj.length) : argsObj;
  if (rw) {
    if (this.$wbwindow.Proxy) {
      args[0] = this.wrapScriptTextJsProxy(argsObj[0]);
    } else {
      args[0] = argsObj[0].replace(/\blocation\b/g, 'WB_wombat_$&');
    }
    for (var i = 1; i < argsObj.length; ++i) {
      args[i] = this.proxyToObj(argsObj[i]);
    }
  }
  // setTimeout|setInterval does not require its this arg to be window so just in case
  // someone got funky with it
  var thisObj = this.proxyToObj(fnThis);
  if (originalFn.__WB_orig_apply) {
    return originalFn.__WB_orig_apply(thisObj, args);
  }
  return originalFn.apply(thisObj, args);
};

/**
 * Rewrites the value of used in to set SomeElement.[innerHTML|outerHTML]
 * iframe.srcdoc, or style.textContent handling edge cases e.g. script tags.
 *
 * If the element is a style tag and it has a sheet after the new value is set
 * it, the sheet, is checked for media rules.
 *
 * @param {Object} thisObj
 * @param {Function} oSetter
 * @param {?string} newValue
 */
Wombat.prototype.rewriteHTMLAssign = function(thisObj, oSetter, newValue) {
  var res = newValue;
  var tagName = thisObj.tagName;
  if (
    !thisObj._no_rewrite &&
    !(thisObj instanceof this.$wbwindow.HTMLTemplateElement)
  ) {
    if (tagName === 'STYLE') {
      res = this.rewriteStyle(newValue);
    } else if (tagName === 'SCRIPT') {
      // script tags are used to hold HTML for later use
      // check if this contains tags or a script

      if (newValue && this.IsTagRegex.test(newValue)) {
        res = this.rewriteHtml(newValue);
      }

      var excludes = [];

      // likely actual JS, not tags
      if (res === newValue) {
        if (
          !this.skipWrapScriptBasedOnType(thisObj.type) &&
          !this.skipWrapScriptTextBasedOnText(newValue, excludes)
        ) {
          res = this.wrapScriptTextJsProxy(res, excludes);
        }
      }
    } else {
      res = this.rewriteHtml(newValue);
    }
  }
  oSetter.call(thisObj, res);
  if (
    this.wbUseAFWorker &&
    this.WBAutoFetchWorker &&
    tagName === 'STYLE' &&
    thisObj.sheet != null
  ) {
    // got to preserve all the things
    this.WBAutoFetchWorker.deferredSheetExtraction(thisObj.sheet);
  }
};

/**
 * Rewrites the value to be supplied to eval or our injected wrapper
 * @param {Function} rawEvalOrWrapper
 * @param {*} evalArg
 * @return {*}
 */
Wombat.prototype.rewriteEvalArg = function(
  rawEvalOrWrapper,
  evalArg,
  extraArg
) {
  if (
    this.$wbwindow.TrustedScript &&
    evalArg instanceof this.$wbwindow.TrustedScript
  ) {
    evalArg = evalArg.toString();
  }
  var excludes = [];
  var toBeEvald =
    this.isString(evalArg) &&
    !this.skipWrapScriptTextBasedOnText(evalArg, excludes)
      ? this.wrapScriptTextJsProxy(evalArg, excludes)
      : this.otherEvalRewrite(evalArg);
  return rawEvalOrWrapper(toBeEvald, extraArg);
};

/**
 * Apply other eval specific rewriting
 * Currently just rewrite import('')
 *
 */

Wombat.prototype.otherEvalRewrite = function(value) {
  if (typeof value !== 'string') {
    return value;
  }
  return value.replace(this.IMPORT_JS_REGEX, this.styleReplacer);
};

/**
 * Applies an Event property getter override for the supplied property
 * @param {string} attr
 * @param {Object} [eventProto]
 */
Wombat.prototype.addEventOverride = function(attr, eventProto) {
  var theProto = eventProto;
  if (!eventProto) {
    theProto = this.$wbwindow.MessageEvent.prototype;
  }
  var origGetter = this.getOrigGetter(theProto, attr);
  if (!origGetter) return;
  this.defGetterProp(theProto, attr, function() {
    if (this['_' + attr] != null) {
      return this['_' + attr];
    }
    return origGetter.call(this);
  });
};

/**
 * Returns T/F indicating if the supplied attribute node is to be rewritten
 * @param {Object} attr
 * @return {boolean}
 */
Wombat.prototype.isAttrObjRewrite = function(attr) {
  if (!attr) return false;
  var tagName = attr.ownerElement && attr.ownerElement.tagName;
  return this.shouldRewriteAttr(tagName, attr.nodeName);
};

/**
 * Defines a new getter and setter function for the supplied
 * property of the Attr interface
 * @param {Object} attrProto
 * @param {string} prop
 */
Wombat.prototype.newAttrObjGetSet = function(attrProto, prop) {
  var wombat = this;
  var oGetter = this.getOrigGetter(attrProto, prop);
  var oSetter = this.getOrigSetter(attrProto, prop);
  this.defProp(
    attrProto,
    prop,
    function newAttrObjSetter(newValue) {
      var obj = wombat.proxyToObj(this);
      var res = newValue;
      if (wombat.isAttrObjRewrite(obj)) {
        res = wombat.performAttributeRewrite(
          obj.ownerElement,
          obj.name,
          newValue,
          obj.ownerDocument,
          false
        );
      }
      return oSetter.call(obj, res);
    },
    function newAttrObjGetter() {
      var obj = wombat.proxyToObj(this);
      var res = oGetter.call(obj);
      if (wombat.isAttrObjRewrite(obj)) {
        return wombat.extractOriginalURL(res);
      }
      return res;
    }
  );
};

/**
 * Overrides the nodeValue property of the Attr interface
 */
Wombat.prototype.overrideAttrProps = function() {
  var attrProto = this.$wbwindow.Attr.prototype;
  this.newAttrObjGetSet(attrProto, 'value');
  this.newAttrObjGetSet(attrProto, 'nodeValue');
  this.newAttrObjGetSet(attrProto, 'textContent');
};

/**
 * Applies an override the attribute get/set override
 * @param {Object} obj
 * @param {string} attr
 * @param {string} mod
 */
Wombat.prototype.overrideAttr = function(obj, attr, mod) {
  var orig_getter = this.getOrigGetter(obj, attr);
  var orig_setter = this.getOrigSetter(obj, attr);
  var wombat = this;

  var setter = function newAttrPropSetter(orig) {
    if (mod === 'js_') {
      if (!this.__$removedWBOSRC$__) {
        wombat.removeWBOSRC(this);
      }
    }
    var val = wombat.rewriteUrl(
      orig,
      false,
      this.type === 'module' ? 'esm_' : mod
    );
    if (orig_setter) {
      return orig_setter.call(this, val);
    } else if (wombat.wb_setAttribute) {
      return wombat.wb_setAttribute.call(this, attr, val);
    }
  };

  var getter = function newAttrPropGetter() {
    var res;
    if (orig_getter) {
      res = orig_getter.call(this);
    } else if (wombat.wb_getAttribute) {
      res = wombat.wb_getAttribute.call(this, attr);
    }
    res = wombat.extractOriginalURL(res);
    if (this.__WB_blank && res === 'about:blank') {
      return '';
    }
    return res;
  };

  this.defProp(obj, attr, setter, getter);
};

/**
 * Applies an attribute getter override IFF an original getter exists
 * @param {Object} proto
 * @param {string} prop
 * @param {*} [cond]
 */
Wombat.prototype.overridePropExtract = function(proto, prop) {
  var orig_getter = this.getOrigGetter(proto, prop);
  var wombat = this;
  if (orig_getter) {
    var new_getter = function() {
      var obj = wombat.proxyToObj(this);
      var res = orig_getter.call(obj);
      if (obj.__WB_no_unrewrite) {
        return res;
      }
      return wombat.extractOriginalURL(res);
    };
    this.defGetterProp(proto, prop, new_getter);
  }
};

/**
 * Applies an attribute setter override to de-proxy the prop
 * @param {Object} proto
 * @param {string} prop
 * @param {*} [cond]
 */
Wombat.prototype.overrideDeProxyPropAssign = function(proto, prop) {
  var orig_setter = this.getOrigSetter(proto, prop);
  var orig_getter = this.getOrigGetter(proto, prop);
  var wombat = this;
  if (orig_setter) {
    var new_setter = function(value) {
      return orig_setter.call(
        wombat.proxyToObj(this),
        wombat.proxyToObj(value)
      );
    };
    this.defProp(proto, prop, new_setter, orig_getter);
  }
};

/**
 * Overrides referrer -- if top-replay frame, referrer should be "", otherwise extractOriginURL
 * @param {Object} proto
 * @param {string} prop
 * @param {*} [cond]
 */
Wombat.prototype.overrideReferrer = function($document) {
  var orig_getter = this.getOrigGetter($document, 'referrer');
  var wombat = this;
  if (orig_getter) {
    var new_getter = function() {
      var obj = wombat.proxyToObj(this);

      var $win = this.defaultView;

      // if top replay-frame, referrer should always be ""
      if ($win === $win.__WB_replay_top) {
        return '';
      }

      var res = orig_getter.call(obj);

      return wombat.extractOriginalURL(res);
    };
    this.defGetterProp($document, 'referrer', new_getter);
  }
};

/**
 * Applies an attribute getter override IFF an original getter exists that
 * ensures that the results of retrieving the attributes value is not a
 * wombat Proxy
 * @param {Object} proto
 * @param {string} prop
 */
Wombat.prototype.overridePropToProxy = function(proto, prop) {
  var orig_getter = this.getOrigGetter(proto, prop);
  if (orig_getter) {
    var wombat = this;
    var new_getter = function overridePropToProxyNewGetter() {
      return wombat.objToProxy(orig_getter.call(this));
    };
    this.defGetterProp(proto, prop, new_getter);
  }
};

/**
 * Applies an override to supplied history function name IFF it exists
 * @param {string} funcName
 * @return {?function}
 */
Wombat.prototype.overrideHistoryFunc = function(funcName) {
  if (!this.$wbwindow.history) return undefined;
  var orig_func = this.$wbwindow.history[funcName];
  if (!orig_func) return undefined;

  this.$wbwindow.history['_orig_' + funcName] = orig_func;

  this.$wbwindow.history.___wb_ownWindow = this.$wbwindow;

  var wombat = this;

  var rewrittenFunc = function histNewFunc(stateObj, title, url) {
    // in case functions rebound to different history obj!
    var historyWin = this.___wb_ownWindow || wombat.$wbwindow;

    url = wombat.extractOriginalURL(url);

    var wombatLocation = historyWin.WB_wombat_location;
    var rewritten_url;
    var resolvedURL;
    if (url) {
      var parser = wombat._makeURLParser(url, historyWin.document);
      resolvedURL = parser.href;

      rewritten_url = wombat.rewriteUrl(resolvedURL);

      if (
        resolvedURL !== wombatLocation.origin &&
        wombatLocation.href !== 'about:blank' &&
        !wombat.startsWith(resolvedURL, wombatLocation.origin + '/')
      ) {
        throw new DOMException('Invalid history change: ' + resolvedURL);
      }
    } else {
      resolvedURL = wombatLocation.href;
    }

    orig_func.call(this, stateObj, title, rewritten_url);

    var origTitle = historyWin.document.title;

    if (wombat.WBAutoFetchWorker) {
      historyWin.setTimeout(function() {
        if (!title && historyWin.document.title !== origTitle) {
          title = historyWin.document.title;
        }

        wombat.WBAutoFetchWorker.fetchAsPage(rewritten_url, resolvedURL, title);
      }, 100);
    }

    wombat.sendHistoryUpdate(resolvedURL, title, historyWin);
  };

  this.$wbwindow.history[funcName] = rewrittenFunc;
  if (this.$wbwindow.History && this.$wbwindow.History.prototype) {
    this.$wbwindow.History.prototype[funcName] = rewrittenFunc;
  }

  return rewrittenFunc;
};

/**
 * Applies an getter/setter override to the supplied style interface's attribute
 * and prop name combination
 * @param {Object} obj
 * @param {string} attr
 * @param {string} [propName]
 */
Wombat.prototype.overrideStyleAttr = function(obj, attr, propName) {
  var orig_getter = this.getOrigGetter(obj, attr);
  var orig_setter = this.getOrigSetter(obj, attr);

  var wombat = this;

  var setter = function overrideStyleAttrSetter(orig) {
    var val = wombat.rewriteStyle(orig);
    if (orig_setter) {
      orig_setter.call(this, val);
    } else {
      this.setProperty(propName, val);
    }
    return val;
  };

  var getter = orig_getter;

  var extractUrl = function(_, p1, p2, p3, p4) {
    return p1 + (p2 || '') + wombat.extractOriginalURL(p3) + p4;
  };

  var EXTRACT_URL_RX = /(url\()(['"])?(.*?)(\2\))/;

  if (!orig_getter) {
    getter = function overrideStyleAttrGetter() {
      var res = this.getPropertyValue(propName);
      if (res && res.startsWith('url(')) {
        res = res.replace(EXTRACT_URL_RX, extractUrl);
      }
      return res;
    };
  }

  if ((orig_setter && orig_getter) || propName) {
    this.defProp(obj, attr, setter, getter);
  }
};

/**
 * Applies an override to the setProperty function
 * @param style_proto
 */
Wombat.prototype.overrideStyleSetProp = function(style_proto) {
  var orig_setProp = style_proto.setProperty;
  var wombat = this;
  style_proto.setProperty = function rwSetProperty(name, value, priority) {
    var rwvalue = wombat.rewriteStyle(value);
    return orig_setProp.call(this, name, rwvalue, priority);
  };
};

/**
 * Overrides the getter and setter functions for the properties listed in
 * {@link Wombat#URL_PROPS} for the `a` and `area` tags
 * @param {Object} whichObj
 */
Wombat.prototype.overrideAnchorAreaElem = function(whichObj) {
  if (!whichObj || !whichObj.prototype) return;
  var originalGetSets = {};
  var originalProto = whichObj.prototype;

  var anchorAreaSetter = function anchorAreaSetter(prop, value) {
    var func = originalGetSets['set_' + prop];
    if (func) return func.call(this, value);
    return '';
  };

  var anchorAreaGetter = function anchorAreaGetter(prop) {
    var func = originalGetSets['get_' + prop];
    if (func) return func.call(this);
    return '';
  };

  for (var i = 0; i < this.URL_PROPS.length; i++) {
    var prop = this.URL_PROPS[i];
    originalGetSets['get_' + prop] = this.getOrigGetter(originalProto, prop);
    originalGetSets['set_' + prop] = this.getOrigSetter(originalProto, prop);
    if (Object.defineProperty) {
      this.defProp(
        originalProto,
        prop,
        this.makeSetLocProp(prop, anchorAreaSetter, anchorAreaGetter),
        this.makeGetLocProp(prop, anchorAreaGetter),
        true
      );
    }
  }

  originalProto.toString = function toString() {
    return this.href;
  };
};

/**
 * Overrides the getter and setter functions for the `innerHTML` and `outerHTML`
 * properties of the supplied element
 * @param {Object} elem
 * @param {string} prop
 * @param {boolean} [rewriteGetter]
 */
Wombat.prototype.overrideHtmlAssign = function(elem, prop, rewriteGetter) {
  if (!this.$wbwindow.DOMParser || !elem || !elem.prototype) {
    return;
  }

  var obj = elem.prototype;

  var orig_getter = this.getOrigGetter(obj, prop);
  var orig_setter = this.getOrigSetter(obj, prop);

  if (!orig_setter) return;

  var rewriteFn = this.rewriteHTMLAssign;

  var setter = function overrideHTMLAssignSetter(orig) {
    return rewriteFn(this, orig_setter, orig);
  };

  var wb_unrewrite_rx = this.wb_unrewrite_rx;

  var getter = function overrideHTMLAssignGetter() {
    var res = orig_getter.call(this);
    if (!this._no_rewrite) {
      return res.replace(wb_unrewrite_rx, '');
    }
    return res;
  };

  this.defProp(obj, prop, setter, rewriteGetter ? getter : orig_getter);
};

Wombat.prototype.overrideHtmlAssignSrcDoc = function(elem, prop) {
  var obj = elem.prototype;

  var orig_getter = this.getOrigGetter(obj, prop);
  var orig_setter = this.getOrigSetter(obj, prop);

  var wombat = this;

  var setter = function overrideSetter(orig) {
    this.__wb_srcdoc = orig;

    if (wombat.wb_info.isSW) {
      wombat.blobUrlForIframe(this, orig);
      return orig;
    } else {
      return wombat.rewriteHTMLAssign(this, orig_setter, orig);
    }
  };

  var getter = function overrideGetter() {
    return this.__wb_srcdoc;
  };

  this.defProp(obj, prop, setter, getter);
};

/**
 * Override .dataset attribute on element and wraps in a proxy that unrewrites URLs
 */
Wombat.prototype.overrideDataSet = function() {
  var obj = this.$wbwindow.HTMLElement.prototype;
  var orig_getter = this.getOrigGetter(obj, 'dataset');

  var wombat = this;

  var getter = function wrapDataSet() {
    var dataset = orig_getter.call(this);

    var proxy = new Proxy(dataset, {
      get(target, prop, receiver) {
        var result = target[prop];

        if (
          typeof result === 'string' &&
          wombat.startsWithOneOf(result, wombat.wb_prefixes)
        ) {
          return wombat.extractOriginalURL(result);
        }

        return result;
      }
    });

    return proxy;
  };

  this.defProp(obj, 'dataset', null, getter);
};

/**
 * Override .style attribute on element and wraps in a proxy that unrewrites URLs
 */
Wombat.prototype.overrideStyleProxy = function(overrideProps) {
  var obj = this.$wbwindow.HTMLElement.prototype;
  var orig_setter = this.getOrigSetter(obj, 'style');
  var orig_getter = this.getOrigGetter(obj, 'style');

  var wombat = this;

  var getter = function wrapStyle() {
    var style = orig_getter.call(this);

    var fnCache = {};

    var proxy = new Proxy(style, {
      set(target, prop, value) {
        if (overrideProps.includes(prop)) {
          value = wombat.rewriteStyle(value);
        }

        target[prop] = value;
        return true;
      },

      get(target, prop, receiver) {
        var value = target[prop];

        if (
          typeof value === 'function' &&
          (prop === 'setProperty' || wombat.isNativeFunction(value))
        ) {
          if (!fnCache[prop]) {
            fnCache[prop] = value.bind(style);
          }
          return fnCache[prop];
        }

        return value;
      }
    });

    return proxy;
  };

  this.defProp(obj, 'style', orig_setter, getter);
};

/**
 * Overrides the getter and setter functions for the supplied property
 * on the HTMLIFrameElement
 * @param {string} prop
 */
Wombat.prototype.overrideIframeContentAccess = function(prop) {
  if (
    !this.$wbwindow.HTMLIFrameElement ||
    !this.$wbwindow.HTMLIFrameElement.prototype
  ) {
    return;
  }

  var obj = this.$wbwindow.HTMLIFrameElement.prototype;
  var orig_getter = this.getOrigGetter(obj, prop);

  if (!orig_getter) return;

  var orig_setter = this.getOrigSetter(obj, prop);
  var wombat = this;
  var getter = function overrideIframeContentAccessGetter() {
    wombat.initIframeWombat(this);
    return wombat.objToProxy(orig_getter.call(this));
  };

  this.defProp(obj, prop, orig_setter, getter);
  obj['_get_' + prop] = orig_getter;
};

Wombat.prototype.overrideSWAccess = function($wbwindow) {
  if (
    !$wbwindow.navigator.serviceWorker ||
    !$wbwindow.navigator.serviceWorker.controller
  ) {
    return;
  }

  $wbwindow._WB_wombat_sw = $wbwindow.navigator.serviceWorker;

  var overrideSW = {
    controller: null,
    ready: Promise.resolve({ unregister: function() {} }),
    register: function() {
      return Promise.reject();
    },
    addEventListener: function() {},
    removeEventListener: function() {},
    onmessage: null,
    oncontrollerchange: null,
    getRegistrations: function() {
      return Promise.resolve([]);
    },
    getRegistration: function() {
      return Promise.resolve(undefined);
    },
    startMessages: function() {}
  };

  this.defGetterProp($wbwindow.navigator, 'serviceWorker', function() {
    return overrideSW;
  });
};

/**
 * Overrides the supplied method in order to ensure that the `this` argument
 * of the function is not one of the JS Proxy objects used by wombat.
 * @param {object} cls
 * @param {string} method
 * @param {Object} [obj]
 */
Wombat.prototype.overrideFuncThisProxyToObj = function(cls, method, obj) {
  if (!cls) return;

  var ovrObj = obj;
  if (!obj && cls.prototype && cls.prototype[method]) {
    ovrObj = cls.prototype;
  } else if (!obj && cls[method]) {
    ovrObj = cls;
  }

  if (!ovrObj) return;

  var wombat = this;
  var orig = ovrObj[method];
  ovrObj[method] = function deproxyThis() {
    return orig.apply(wombat.proxyToObj(this), arguments);
  };
};

/**
 * Applies an function override that ensures that the argument the supplied index
 * is not one of the JS Proxy objects used by wombat.
 * @param {Object} cls
 * @param {string} method
 * @param {number} [argumentIdx]
 */
Wombat.prototype.overrideFuncArgProxyToObj = function(
  cls,
  method,
  argumentIdx
) {
  if (!cls || !cls.prototype) return;
  var argIndex = argumentIdx || 0;
  var orig = cls.prototype[method];
  if (!orig) return;
  var wombat = this;
  cls.prototype[method] = function deproxyFnArg() {
    var args = new Array(arguments.length);
    for (var i = 0; i < args.length; i++) {
      if (i === argIndex) {
        args[i] = wombat.proxyToObj(arguments[i]);
      } else {
        args[i] = arguments[i];
      }
    }
    var thisObj = wombat.proxyToObj(this);
    if (orig.__WB_orig_apply) {
      return orig.__WB_orig_apply(thisObj, args);
    }
    return orig.apply(thisObj, args);
  };
};

/**
 * Override Reflect.apply
 */
Wombat.prototype.overrideReflectApply = function($wbwindow) {
  if ($wbwindow.Reflect.__WB_orig_apply) {
    return;
  }
  var orig_apply = $wbwindow.Reflect.apply;
  Object.defineProperty($wbwindow.Reflect, '__WB_orig_apply', {
    value: orig_apply,
    enumarable: false
  });
  var wombat = this;
  $wbwindow.Reflect.apply = function(func, target, args) {
    target = wombat.proxyToObj(target);
    args = wombat.deproxyArrayHandlingArgumentsObj(args);

    return $wbwindow.Reflect.__WB_orig_apply(func, target, args);
  };
};

/**
 * Overrides Function.prototype.apply in order to ensure that none of the
 * arguments of `native` functions are one of the JS Proxy objects used by wombat.
 * @param {Window} $wbwindow
 */
Wombat.prototype.overrideFunctionApply = function($wbwindow) {
  if ($wbwindow.Function.prototype.__WB_orig_apply) {
    return;
  }
  var orig_apply = $wbwindow.Function.prototype.apply;
  Object.defineProperty($wbwindow.Function.prototype, '__WB_orig_apply', {
    value: orig_apply,
    enumarable: false
  });
  var wombat = this;
  $wbwindow.Function.prototype.apply = function apply(obj, args) {
    // if native function, de-proxy
    if (wombat.isNativeFunction(this)) {
      obj = wombat.proxyToObj(obj);
      args = wombat.deproxyArrayHandlingArgumentsObj(args);
    }

    return this.__WB_orig_apply(obj, args);
  };

  this.wb_funToString.apply = orig_apply;
};

/**
 * Overrides Function.prototype.call in order to ensure that none of the
 * arguments of `native` functions are one of the JS Proxy objects used by wombat.
 * @param {Window} $wbwindow
 */
Wombat.prototype.overrideFunctionCall = function($wbwindow) {
  if ($wbwindow.Function.prototype.__WB_orig_call) {
    return;
  }
  var orig_call = $wbwindow.Function.prototype.call;
  Object.defineProperty($wbwindow.Function.prototype, '__WB_orig_call', {
    value: orig_call,
    enumarable: false
  });
  var wombat = this;
  $wbwindow.Function.prototype.call = function call(obj, ...args) {
    // if native function, de-proxy
    if (wombat.isNativeFunction(this)) {
      obj = wombat.proxyToObj(obj);
      args = wombat.deproxyArrayHandlingArgumentsObj(args);
    }

    return this.__WB_orig_call(obj, ...args);
  };

  this.wb_funToString.call = orig_call;
};
/**
 * Override Function.prototype.bind to deproxy the param target
 * in case of native functions
 *
 */
Wombat.prototype.overrideFunctionBind = function($wbwindow) {
  if ($wbwindow.Function.prototype.__WB_orig_bind) {
    return;
  }
  var orig_bind = $wbwindow.Function.prototype.bind;
  Object.defineProperty($wbwindow.Function.prototype, '__WB_orig_bind', {
    value: orig_bind,
    enumarable: false
  });
  var wombat = this;
  $wbwindow.Function.prototype.bind = function bind(obj) {
    var isNative = wombat.isNativeFunction(this);
    var result = isNative
      ? this.__WB_orig_bind.apply(this, arguments)
      : this.__WB_orig_bind.__WB_orig_apply(this, arguments);
    result.__WB_is_native_func__ = isNative;
    return result;
  };
};

/**
 * Overrides the getter and setter functions for the `srcset` property
 * of the supplied Object in order to rewrite accesses and retrievals
 * @param {Object} obj
 * @param {string} [mod]
 */
Wombat.prototype.overrideSrcsetAttr = function(obj, mod) {
  var prop = 'srcset';
  var orig_getter = this.getOrigGetter(obj, prop);
  var orig_setter = this.getOrigSetter(obj, prop);
  var wombat = this;

  var setter = function srcset(orig) {
    var val = wombat.rewriteSrcset(orig, this);
    if (orig_setter) {
      return orig_setter.call(this, val);
    } else if (wombat.wb_setAttribute) {
      return wombat.wb_setAttribute.call(this, prop, val);
    }
  };

  var getter = function srcset() {
    var res;
    if (orig_getter) {
      res = orig_getter.call(this);
    } else if (wombat.wb_getAttribute) {
      res = wombat.wb_getAttribute.call(this, prop);
    }
    res = wombat.extractOriginalURL(res);
    return res;
  };

  this.defProp(obj, prop, setter, getter);
};

/**
 * Overrides the getter and setter functions for the `href` property
 * of the supplied Object in order to rewrite accesses and retrievals
 * @param {Object} obj
 * @param {string} mod
 */
Wombat.prototype.overrideHrefAttr = function(obj, mod) {
  var orig_getter = this.getOrigGetter(obj, 'href');
  var orig_setter = this.getOrigSetter(obj, 'href');

  var wombat = this;

  var setter = function href(orig) {
    var val;
    if (typeof orig !== 'string') {
      orig = String(orig);
    }
    if (mod === 'cs_' && orig.indexOf('data:text/css') === 0) {
      val = wombat.rewriteInlineStyle(orig);
    } else if (this.tagName === 'LINK') {
      val = wombat.rewriteUrl(
        orig,
        false,
        wombat.rwModForElement(this, 'href')
      );
    } else {
      val = wombat.rewriteUrl(orig, false, mod, this.ownerDocument);
    }
    if (orig_setter) {
      return orig_setter.call(this, val);
    } else if (wombat.wb_setAttribute) {
      return wombat.wb_setAttribute.call(this, 'href', val);
    }
  };

  var getter = function href() {
    var res;
    if (orig_getter) {
      res = orig_getter.call(this);
    } else if (wombat.wb_getAttribute) {
      res = wombat.wb_getAttribute.call(this, 'href');
    }
    if (!this._no_rewrite) return wombat.extractOriginalURL(res);
    return res;
  };

  this.defProp(obj, 'href', setter, getter);
};

/**
 * Overrides the getter and setter functions for a property of the Text
 * interface in order to rewrite accesses and retrievals when a text node
 * is the child of the style tag
 * @param {Object} textProto
 * @param {string} whichProp
 */
Wombat.prototype.overrideTextProtoGetSet = function(textProto, whichProp) {
  var orig_getter = this.getOrigGetter(textProto, whichProp);
  var wombat = this;
  var setter;
  // data, from CharacterData, is both readable and writable whereas wholeText, from Text, is not
  if (whichProp === 'data') {
    var orig_setter = this.getOrigSetter(textProto, whichProp);
    setter = function rwTextProtoSetter(orig) {
      var res = orig;
      if (
        !this._no_rewrite &&
        this.parentElement &&
        this.parentElement.tagName === 'STYLE'
      ) {
        res = wombat.rewriteStyle(orig);
      }
      return orig_setter.call(this, res);
    };
  }
  var getter = function rwTextProtoGetter() {
    var res = orig_getter.call(this);
    if (
      !this._no_rewrite &&
      this.parentElement &&
      this.parentElement.tagName === 'STYLE'
    ) {
      return res.replace(wombat.wb_unrewrite_rx, '');
    }
    return res;
  };
  this.defProp(textProto, whichProp, setter, getter);
};

/**
 * Overrides the constructor of an UIEvent object in order to ensure
 * that the `view`, `relatedTarget`, and `target` arguments of the
 * constructor are not a JS Proxy used by wombat.
 * @param {string} which
 */
Wombat.prototype.overrideAnUIEvent = function(which) {
  var didOverrideKey = '__wb_' + which + '_overridden';
  var ConstructorFN = this.$wbwindow[which];
  if (
    !ConstructorFN ||
    !ConstructorFN.prototype ||
    ConstructorFN.prototype[didOverrideKey]
  )
    return;
  // ensure if and when view is accessed it is proxied
  var wombat = this;
  this.overridePropToProxy(ConstructorFN.prototype, 'view');
  var initFNKey = 'init' + which;
  if (ConstructorFN.prototype[initFNKey]) {
    var originalInitFn = ConstructorFN.prototype[initFNKey];
    ConstructorFN.prototype[initFNKey] = function() {
      var thisObj = wombat.proxyToObj(this);
      if (arguments.length === 0 || arguments.length < 3) {
        if (originalInitFn.__WB_orig_apply) {
          return originalInitFn.__WB_orig_apply(thisObj, arguments);
        }
        return originalInitFn.apply(thisObj, arguments);
      }
      var newArgs = new Array(arguments.length);
      for (var i = 0; i < arguments.length; i++) {
        if (i === 3) {
          newArgs[i] = wombat.proxyToObj(arguments[i]);
        } else {
          newArgs[i] = arguments[i];
        }
      }
      if (originalInitFn.__WB_orig_apply) {
        return originalInitFn.__WB_orig_apply(thisObj, newArgs);
      }
      return originalInitFn.apply(thisObj, newArgs);
    };
  }
  this.$wbwindow[which] = (function(EventConstructor) {
    return function NewEventConstructor(type, init) {
      wombat.domConstructorErrorChecker(this, which, arguments);
      if (init) {
        if (init.view != null) {
          init.view = wombat.proxyToObj(init.view);
        }
        if (init.relatedTarget != null) {
          init.relatedTarget = wombat.proxyToObj(init.relatedTarget);
        }
        if (init.target != null) {
          init.target = wombat.proxyToObj(init.target);
        }
      }
      return new EventConstructor(type, init);
    };
  })(ConstructorFN);
  this.$wbwindow[which].prototype = ConstructorFN.prototype;
  Object.defineProperty(this.$wbwindow[which].prototype, 'constructor', {
    value: this.$wbwindow[which]
  });
  this.$wbwindow[which].prototype[didOverrideKey] = true;
};

/**
 * Rewrites the arguments supplied to the functions of the ParentNode interface
 * @param {Object} fnThis
 * @param {function} originalFn
 * @param {Object} argsObj
 * @return {*}
 */
Wombat.prototype.rewriteParentNodeFn = function(fnThis, originalFn, argsObj) {
  var argArr = this._no_rewrite
    ? argsObj
    : this.rewriteElementsInArguments(argsObj);
  var thisObj = this.proxyToObj(fnThis);
  if (originalFn.__WB_orig_apply) {
    return originalFn.__WB_orig_apply(thisObj, argArr);
  }
  return originalFn.apply(thisObj, argArr);
};

/**
 * Overrides the append and prepend functions on the supplied object in order
 * to ensure that the elements or string of HTML supplied as arguments to these
 * functions are rewritten
 * @param {Object} obj
 * @see https://developer.mozilla.org/en-US/docs/Web/API/ParentNode/append
 * @see https://developer.mozilla.org/en-US/docs/Web/API/ParentNode/prepend
 */
Wombat.prototype.overrideParentNodeAppendPrepend = function(obj) {
  var rewriteParentNodeFn = this.rewriteParentNodeFn;
  if (obj.prototype.append) {
    var originalAppend = obj.prototype.append;
    obj.prototype.append = function append() {
      return rewriteParentNodeFn(this, originalAppend, arguments);
    };
  }
  if (obj.prototype.prepend) {
    var originalPrepend = obj.prototype.prepend;
    obj.prototype.prepend = function prepend() {
      return rewriteParentNodeFn(this, originalPrepend, arguments);
    };
  }
};

/**
 * Overrides the `innerHTML` property and `append`, `prepend` functions
 * on the ShadowRoot interface in order to ensure any HTML elements
 * added via these methods are rewritten
 * @see https://developer.mozilla.org/en-US/docs/Web/API/ShadowRoot
 */
Wombat.prototype.overrideShadowDom = function() {
  if (!this.$wbwindow.ShadowRoot || !this.$wbwindow.ShadowRoot.prototype) {
    return;
  }
  // shadow root inherits from DocumentFragment, Node, and ParentNode not Element
  this.overrideHtmlAssign(this.$wbwindow.ShadowRoot, 'innerHTML', true);
  this.overrideParentNodeAppendPrepend(this.$wbwindow.ShadowRoot);
};

/**
 * Applies an override to the ChildNode interface that is inherited by
 * the supplied Object. If the textIface argument is truthy the rewrite function
 * used is {@link rewriteChildNodeFn} otherwise {@link rewriteTextNodeFn}
 * @param {*} ifaceWithChildNode
 * @param {boolean} [textIface]
 */
Wombat.prototype.overrideChildNodeInterface = function(
  ifaceWithChildNode,
  textIface
) {
  if (!ifaceWithChildNode || !ifaceWithChildNode.prototype) return;
  var rewriteFn = textIface ? this.rewriteTextNodeFn : this.rewriteChildNodeFn;
  if (ifaceWithChildNode.prototype.before) {
    var originalBefore = ifaceWithChildNode.prototype.before;
    ifaceWithChildNode.prototype.before = function before() {
      return rewriteFn(this, originalBefore, arguments);
    };
  }
  if (ifaceWithChildNode.prototype.after) {
    var originalAfter = ifaceWithChildNode.prototype.after;
    ifaceWithChildNode.prototype.after = function after() {
      return rewriteFn(this, originalAfter, arguments);
    };
  }
  if (ifaceWithChildNode.prototype.replaceWith) {
    var originalReplaceWith = ifaceWithChildNode.prototype.replaceWith;
    ifaceWithChildNode.prototype.replaceWith = function replaceWith() {
      return rewriteFn(this, originalReplaceWith, arguments);
    };
  }
};

/**
 * Applies overrides to the `appendData`, `insertData`, and `replaceData` functions
 * and `data` and `wholeText` properties on the Text interface in order to ensure
 * CSS strings are rewritten when Text nodes are children of the style tag
 */
Wombat.prototype.initTextNodeOverrides = function() {
  var Text = this.$wbwindow.Text;
  if (!Text || !Text.prototype) return;
  // https://dom.spec.whatwg.org/#characterdata and https://dom.spec.whatwg.org/#interface-text
  // depending on the JS frameworks used some pages include JS that will append a single text node child
  // to a style tag and then progressively modify that text nodes data for changing the css values that
  // style tag contains
  var textProto = Text.prototype;
  // override inherited CharacterData functions
  var rewriteTextProtoFunction = this.rewriteTextNodeFn;
  if (textProto.appendData) {
    var originalAppendData = textProto.appendData;
    textProto.appendData = function appendData() {
      return rewriteTextProtoFunction(this, originalAppendData, arguments);
    };
  }
  if (textProto.insertData) {
    var originalInsertData = textProto.insertData;
    textProto.insertData = function insertData() {
      return rewriteTextProtoFunction(this, originalInsertData, arguments);
    };
  }
  if (textProto.replaceData) {
    var originalReplaceData = textProto.replaceData;
    textProto.replaceData = function replaceData() {
      return rewriteTextProtoFunction(this, originalReplaceData, arguments);
    };
  }
  this.overrideChildNodeInterface(Text, true);
  // override property getters and setters
  this.overrideTextProtoGetSet(textProto, 'data');
  this.overrideTextProtoGetSet(textProto, 'wholeText');
};

/**
 * Applies attribute getter and setter function overrides to the HTML elements
 * and CSS properties that are URLs are rewritten
 */
Wombat.prototype.initAttrOverrides = function() {
  // href attr overrides
  this.overrideHrefAttr(this.$wbwindow.HTMLLinkElement.prototype, 'cs_');
  this.overrideHrefAttr(this.$wbwindow.CSSStyleSheet.prototype, 'cs_');
  this.overrideHrefAttr(this.$wbwindow.HTMLBaseElement.prototype, 'mp_');
  // srcset attr overrides
  this.overrideSrcsetAttr(this.$wbwindow.HTMLImageElement.prototype, 'im_');
  this.overrideSrcsetAttr(this.$wbwindow.HTMLSourceElement.prototype, 'oe_');
  // poster attr overrides
  this.overrideAttr(this.$wbwindow.HTMLVideoElement.prototype, 'poster', 'im_');
  this.overrideAttr(this.$wbwindow.HTMLAudioElement.prototype, 'poster', 'im_');
  // src attr overrides
  this.overrideAttr(this.$wbwindow.HTMLImageElement.prototype, 'src', 'im_');
  this.overrideAttr(this.$wbwindow.HTMLInputElement.prototype, 'src', 'oe_');
  this.overrideAttr(this.$wbwindow.HTMLEmbedElement.prototype, 'src', 'oe_');
  this.overrideAttr(this.$wbwindow.HTMLMediaElement.prototype, 'src', 'oe_');
  this.overrideAttr(this.$wbwindow.HTMLVideoElement.prototype, 'src', 'oe_');
  this.overrideAttr(this.$wbwindow.HTMLAudioElement.prototype, 'src', 'oe_');
  this.overrideAttr(this.$wbwindow.HTMLSourceElement.prototype, 'src', 'oe_');
  if (window.HTMLTrackElement && window.HTMLTrackElement.prototype) {
    this.overrideAttr(this.$wbwindow.HTMLTrackElement.prototype, 'src', 'oe_');
  }
  this.overrideAttr(this.$wbwindow.HTMLIFrameElement.prototype, 'src', 'if_');
  if (
    this.$wbwindow.HTMLFrameElement &&
    this.$wbwindow.HTMLFrameElement.prototype
  ) {
    this.overrideAttr(this.$wbwindow.HTMLFrameElement.prototype, 'src', 'fr_');
  }
  this.overrideAttr(this.$wbwindow.HTMLScriptElement.prototype, 'src', 'js_');
  // other attr overrides
  this.overrideAttr(this.$wbwindow.HTMLObjectElement.prototype, 'data', 'oe_');
  this.overrideAttr(
    this.$wbwindow.HTMLObjectElement.prototype,
    'codebase',
    'oe_'
  );
  this.overrideAttr(this.$wbwindow.HTMLMetaElement.prototype, 'content', 'mp_');
  this.overrideAttr(this.$wbwindow.HTMLFormElement.prototype, 'action', 'mp_');
  this.overrideAttr(this.$wbwindow.HTMLQuoteElement.prototype, 'cite', 'mp_');
  this.overrideAttr(this.$wbwindow.HTMLModElement.prototype, 'cite', 'mp_');
  // a, area tag overrides
  this.overrideAnchorAreaElem(this.$wbwindow.HTMLAnchorElement);
  this.overrideAnchorAreaElem(this.$wbwindow.HTMLAreaElement);

  var style_proto = this.$wbwindow.CSSStyleDeclaration.prototype;

  var cssAttrToProps = {
    background: 'background',
    backgroundImage: 'background-image',
    cursor: 'cursor',
    listStyle: 'list-style',
    listStyleImage: 'list-style-image',
    border: 'border',
    borderImage: 'border-image',
    borderImageSource: 'border-image-source',
    maskImage: 'mask-image'
  };

  this.overrideStyleProxy(Object.values(cssAttrToProps));

  // For FF < 144
  if (this.$wbwindow.CSS2Properties) {
    style_proto = this.$wbwindow.CSS2Properties.prototype;
  }
  // For FF >= 144
  if (this.$wbwindow.CSSStyleProperties) {
    style_proto = this.$wbwindow.CSSStyleProperties.prototype;
  }

  this.overrideStyleAttr(style_proto, 'cssText');

  for (var [attr, prop] of Object.entries(cssAttrToProps)) {
    this.overrideStyleAttr(style_proto, attr, prop);
  }

  this.overrideStyleSetProp(style_proto);

  if (this.$wbwindow.CSSStyleSheet && this.$wbwindow.CSSStyleSheet.prototype) {
    // https://developer.mozilla.org/en-US/docs/Web/API/CSSStyleSheet/insertRule
    // ruleText is a string of raw css....
    var wombat = this;
    var oInsertRule = this.$wbwindow.CSSStyleSheet.prototype.insertRule;
    this.$wbwindow.CSSStyleSheet.prototype.insertRule = function insertRule(
      ruleText,
      index
    ) {
      return oInsertRule.call(this, wombat.rewriteStyle(ruleText), index);
    };
  }

  if (this.$wbwindow.CSSRule && this.$wbwindow.CSSRule.prototype) {
    this.overrideStyleAttr(this.$wbwindow.CSSRule.prototype, 'cssText');
  }
};

/**
 * Applies overrides to CSSStyleValue.[parse,parseAll], CSSKeywordValue, and
 * StylePropertyMap in order to ensure the URLs these interfaces operate on
 * are rewritten. Gotta love Chrome.
 * @see https://drafts.css-houdini.org/css-typed-om-1/
 */
Wombat.prototype.initCSSOMOverrides = function() {
  var wombat = this;
  if (this.$wbwindow.CSSStyleValue) {
    var cssStyleValueOverride = function(CSSSV, which) {
      var oFN = CSSSV[which];
      CSSSV[which] = function parseOrParseAllOverride(property, cssText) {
        if (cssText == null) return oFN.call(this, property, cssText);
        var rwCSSText = wombat.noExceptRewriteStyle(cssText);
        return oFN.call(this, property, rwCSSText);
      };
    };

    if (
      this.$wbwindow.CSSStyleValue.parse &&
      this.$wbwindow.CSSStyleValue.parse.toString().indexOf('[native code]') > 0
    ) {
      cssStyleValueOverride(this.$wbwindow.CSSStyleValue, 'parse');
    }

    if (
      this.$wbwindow.CSSStyleValue.parseAll &&
      this.$wbwindow.CSSStyleValue.parseAll
        .toString()
        .indexOf('[native code]') > 0
    ) {
      cssStyleValueOverride(this.$wbwindow.CSSStyleValue, 'parseAll');
    }
  }

  if (
    this.$wbwindow.CSSKeywordValue &&
    this.$wbwindow.CSSKeywordValue.prototype
  ) {
    var oCSSKV = this.$wbwindow.CSSKeywordValue;
    this.$wbwindow.CSSKeywordValue = (function(CSSKeywordValue_) {
      return function CSSKeywordValue(cssValue) {
        wombat.domConstructorErrorChecker(this, 'CSSKeywordValue', arguments);
        return new CSSKeywordValue_(wombat.rewriteStyle(cssValue));
      };
    })(this.$wbwindow.CSSKeywordValue);
    this.$wbwindow.CSSKeywordValue.prototype = oCSSKV.prototype;
    Object.defineProperty(
      this.$wbwindow.CSSKeywordValue.prototype,
      'constructor',
      {
        value: this.$wbwindow.CSSKeywordValue
      }
    );
    addToStringTagToClass(this.$wbwindow.CSSKeywordValue, 'CSSKeywordValue');
  }

  if (
    this.$wbwindow.StylePropertyMap &&
    this.$wbwindow.StylePropertyMap.prototype
  ) {
    var originalSet = this.$wbwindow.StylePropertyMap.prototype.set;
    this.$wbwindow.StylePropertyMap.prototype.set = function set() {
      if (arguments.length <= 1) {
        if (originalSet.__WB_orig_apply) {
          return originalSet.__WB_orig_apply(this, arguments);
        }
        return originalSet.apply(this, arguments);
      }
      var newArgs = new Array(arguments.length);
      newArgs[0] = arguments[0];
      for (var i = 1; i < arguments.length; i++) {
        newArgs[i] = wombat.noExceptRewriteStyle(arguments[i]);
      }
      if (originalSet.__WB_orig_apply) {
        return originalSet.__WB_orig_apply(this, newArgs);
      }
      return originalSet.apply(this, newArgs);
    };

    var originalAppend = this.$wbwindow.StylePropertyMap.prototype.append;
    this.$wbwindow.StylePropertyMap.prototype.append = function append() {
      if (arguments.length <= 1) {
        if (originalSet.__WB_orig_apply) {
          return originalAppend.__WB_orig_apply(this, arguments);
        }
        return originalAppend.apply(this, arguments);
      }
      var newArgs = new Array(arguments.length);
      newArgs[0] = arguments[0];
      for (var i = 1; i < arguments.length; i++) {
        newArgs[i] = wombat.noExceptRewriteStyle(arguments[i]);
      }
      if (originalAppend.__WB_orig_apply) {
        return originalAppend.__WB_orig_apply(this, newArgs);
      }
      return originalAppend.apply(this, newArgs);
    };
  }
};

/**
 * Applies an overrides to the Audio constructor in order to ensure its URL
 * argument is rewritten
 */
Wombat.prototype.initAudioOverride = function() {
  if (!this.$wbwindow.Audio) return;
  var orig_audio = this.$wbwindow.Audio;
  var wombat = this;
  this.$wbwindow.Audio = (function(Audio_) {
    return function Audio(url) {
      wombat.domConstructorErrorChecker(this, 'Audio');
      return new Audio_(wombat.rewriteUrl(url, true, 'oe_'));
    };
  })(this.$wbwindow.Audio);

  this.$wbwindow.Audio.prototype = orig_audio.prototype;
  Object.defineProperty(this.$wbwindow.Audio.prototype, 'constructor', {
    value: this.$wbwindow.Audio
  });
  addToStringTagToClass(this.$wbwindow.Audio, 'HTMLAudioElement');
};

/**
 * Initializes the BAD_PREFIXES array using the supplied prefix
 * @param {string} prefix
 */
Wombat.prototype.initBadPrefixes = function(prefix) {
  this.BAD_PREFIXES = [
    'http:' + prefix,
    'https:' + prefix,
    'http:/' + prefix,
    'https:/' + prefix
  ];
};

/**
 * Applies an override to crypto.getRandomValues in order to make
 * the values it returns are deterministic during replay
 */
Wombat.prototype.initCryptoRandom = function() {
  if (!this.$wbwindow.crypto || !this.$wbwindow.Crypto) return;
  var wombat = this;
  var new_getrandom = function getRandomValues(array) {
    for (var i = 0; i < array.length; i++) {
      array[i] = parseInt(wombat.$wbwindow.Math.random() * 4294967296);
    }
    return array;
  };
  this.$wbwindow.Crypto.prototype.getRandomValues = new_getrandom;
  this.$wbwindow.crypto.getRandomValues = new_getrandom;
};

/**
 * Applies an override to the Date object in order to ensure that
 * all Dates used during replay are in the datetime of replay
 * @param {string} timestamp
 */
Wombat.prototype.initDateOverride = function(timestamp) {
  if (this.$wbwindow.__wb_Date_now) return;
  var newTimestamp = parseInt(timestamp) * 1000;
  // var timezone = new Date().getTimezoneOffset() * 60 * 1000;
  // Already UTC!
  var timezone = 0;
  var start_now = this.$wbwindow.Date.now();
  var timediff = start_now - (newTimestamp - timezone);

  var orig_date = this.$wbwindow.Date;

  var orig_utc = this.$wbwindow.Date.UTC;
  var orig_parse = this.$wbwindow.Date.parse;
  var orig_now = this.$wbwindow.Date.now;

  this.$wbwindow.__wb_Date_now = orig_now;

  this.$wbwindow.Date = (function(Date_) {
    return function Date(A, B, C, D, E, F, G) {
      // [native code]
      // Apply doesn't work for constructors and Date doesn't
      // seem to like undefined args, so must explicitly
      // call constructor for each possible args 0..7
      if (A === undefined) {
        return new Date_(orig_now() - timediff);
      } else if (B === undefined) {
        return new Date_(A);
      } else if (C === undefined) {
        return new Date_(A, B);
      } else if (D === undefined) {
        return new Date_(A, B, C);
      } else if (E === undefined) {
        return new Date_(A, B, C, D);
      } else if (F === undefined) {
        return new Date_(A, B, C, D, E);
      } else if (G === undefined) {
        return new Date_(A, B, C, D, E, F);
      } else {
        return new Date_(A, B, C, D, E, F, G);
      }
    };
  })(this.$wbwindow.Date);

  this.$wbwindow.Date.prototype = orig_date.prototype;

  this.$wbwindow.Date.now = function now() {
    return orig_now() - timediff;
  };

  this.$wbwindow.Date.UTC = orig_utc;
  this.$wbwindow.Date.parse = orig_parse;

  this.$wbwindow.Date.__WB_timediff = timediff;

  this.$wbwindow.Date.prototype.getTimezoneOffset = function() {
    return 0;
  };

  var orig_toString = this.$wbwindow.Date.prototype.toString;
  this.$wbwindow.Date.prototype.toString = function() {
    var string = orig_toString.call(this).split(' GMT')[0];
    if (string === 'Invalid Date') {
      return string;
    }
    return string + ' GMT+0000 (Coordinated Universal Time)';
  };

  var orig_toTimeString = this.$wbwindow.Date.prototype.toTimeString;
  this.$wbwindow.Date.prototype.toTimeString = function() {
    var string = orig_toTimeString.call(this).split(' GMT')[0];
    return string + ' GMT+0000 (Coordinated Universal Time)';
  };

  Object.defineProperty(this.$wbwindow.Date.prototype, 'constructor', {
    value: this.$wbwindow.Date
  });
};

Wombat.prototype.initBlobOverride = function() {
  // don't use for SW replay as blob: iframes won't have access to SW
  if (!this.$wbwindow.Blob || this.wb_info.isSW) {
    return;
  }

  var orig_blob = this.$wbwindow.Blob;

  var wombat = this;

  this.$wbwindow.Blob = (function(Blob_) {
    return function Blob(array, options) {
      if (
        options &&
        (options.type === 'application/xhtml+xml' ||
          options.type === 'text/html')
      ) {
        // for now, just handle single string case
        if (
          array.length === 1 &&
          typeof array[0] === 'string' &&
          wombat.startsWith(array[0], '<!DOCTYPE html>')
        ) {
          array[0] = wombat.rewriteHtml(array[0]);
          options.type = 'text/html';
        }
      }

      return new Blob_(array, options);
    };
  })(this.$wbwindow.Blob);

  this.$wbwindow.Blob.prototype = orig_blob.prototype;
};

Wombat.prototype.initIntersectionObsOverride = function() {
  var orig_iobs = this.$wbwindow.IntersectionObserver;

  var wombat = this;

  this.$wbwindow.IntersectionObserver = (function(IObs) {
    return function(callback, options) {
      if (options && options.root) {
        options.root = wombat.proxyToObj(options.root);
      }

      return new IObs(callback, options);
    };
  })(this.$wbwindow.IntersectionObserver);

  this.$wbwindow.IntersectionObserver.prototype = orig_iobs.prototype;

  Object.defineProperty(
    this.$wbwindow.IntersectionObserver.prototype,
    'constructor',
    {
      value: this.$wbwindow.IntersectionObserver
    }
  );
};

Wombat.prototype.initWSOverride = function() {
  if (!this.$wbwindow.WebSocket || !this.$wbwindow.WebSocket.prototype) {
    return;
  }

  this.$wbwindow.WebSocket = (function(WebSocket_) {
    function WebSocket(url, protocols) {
      this.openCallbacks = [];
      var ws = this;

      this.addEventListener = function(type, callback) {
        if (type === 'open') {
          ws.openCallbacks.push(callback);
        }
      };
      this.removeEventListener = function() {};
      this.close = function() {};
      this.send = function(data) {
        console.log('ws send', data);
      };

      this.protocol = protocols && protocols.length ? protocols[0] : '';
      this.url = url;
      this.readyState = 1;

      function simOpen() {
        var ev = new CustomEvent('open');
        if (ws.onopen) {
          ws.onopen(ev);
        }
        ws.openCallbacks.forEach(callback => callback(ev));
      }

      setTimeout(simOpen, 500);
    }

    WebSocket.CONNECTING = 0;
    WebSocket.OPEN = 1;
    WebSocket.CLOSING = 2;
    WebSocket.CLOSED = 3;

    return WebSocket;
  })(this.$wbwindow.WebSocket);

  Object.defineProperty(this.$wbwindow.WebSocket.prototype, 'constructor', {
    value: this.$wbwindow.WebSocket
  });

  addToStringTagToClass(this.$wbwindow.WebSocket, 'WebSocket');
};

/**
 * Applies an override to the document.title property in order to ensure
 * that actual top (archive top frame containing the replay iframe) receives
 * document.title updates
 */
Wombat.prototype.initDocTitleOverride = function() {
  var orig_get_title = this.getOrigGetter(this.$wbwindow.document, 'title');
  var orig_set_title = this.getOrigSetter(this.$wbwindow.document, 'title');
  var wombat = this;
  var set_title = function title(value) {
    var res = orig_set_title.call(this, value);
    var message = { wb_type: 'title', title: value };
    wombat.sendTopMessage(message);
    return res;
  };
  this.defProp(this.$wbwindow.document, 'title', set_title, orig_get_title);
};

/**
 * Applies an override to the FontFace constructor in order to ensure font URLs
 * are rewritten
 * @see https://drafts.csswg.org/css-font-loading/#FontFace-interface
 */
Wombat.prototype.initFontFaceOverride = function() {
  if (!this.$wbwindow.FontFace) {
    return;
  }
  var wombat = this;
  var origFontFace = this.$wbwindow.FontFace;
  this.$wbwindow.FontFace = (function(FontFace_) {
    return function FontFace(family, source, descriptors) {
      wombat.domConstructorErrorChecker(this, 'FontFace', arguments, 2);
      var rwSource = source;
      if (source != null) {
        if (typeof source !== 'string') {
          // is CSSOMString or ArrayBuffer or ArrayBufferView
          rwSource = wombat.rewriteInlineStyle(source.toString());
        } else {
          rwSource = wombat.rewriteInlineStyle(source);
        }
      }
      return new FontFace_(family, rwSource, descriptors);
    };
  })(this.$wbwindow.FontFace);
  this.$wbwindow.FontFace.prototype = origFontFace.prototype;
  Object.defineProperty(this.$wbwindow.FontFace.prototype, 'constructor', {
    value: this.$wbwindow.FontFace
  });
  addToStringTagToClass(this.$wbwindow.FontFace, 'FontFace');
};

/**
 * Forces, when possible, the devicePixelRatio property of window to 1
 * in order to ensure deterministic replay
 */
Wombat.prototype.initFixedRatio = function(value) {
  try {
    // otherwise, just set it
    this.$wbwindow.devicePixelRatio = value;
  } catch (e) {}

  // prevent changing, if possible
  if (Object.defineProperty) {
    try {
      // fixed pix ratio
      Object.defineProperty(this.$wbwindow, 'devicePixelRatio', {
        value: value,
        writable: false
      });
    } catch (e) {}
  }
};

/**
 * Initializes wombats path information from the supplied wbinfo object
 * @param {Object} wbinfo
 */
Wombat.prototype.initPaths = function(wbinfo) {
  wbinfo.wombat_opts = wbinfo.wombat_opts || {};
  //this.wb_info = wbinfo;
  Object.assign(this.wb_info, wbinfo);
  this.wb_opts = wbinfo.wombat_opts;
  this.wb_replay_prefix = wbinfo.prefix;
  this.wb_is_proxy = wbinfo.proxy_magic || !this.wb_replay_prefix;
  this.wb_info.top_host = this.wb_info.top_host || '*';
  this.wb_curr_host =
    this.$wbwindow.location.protocol + '//' + this.$wbwindow.location.host;
  this.wb_info.wombat_opts = this.wb_info.wombat_opts || {};
  this.wb_orig_scheme = wbinfo.wombat_scheme + '://';
  this.wb_orig_origin = this.wb_orig_scheme + wbinfo.wombat_host;
  this.wb_abs_prefix = this.wb_replay_prefix;
  if (!wbinfo.is_live && wbinfo.wombat_ts) {
    this.wb_capture_date_part = '/' + wbinfo.wombat_ts + '/';
  } else {
    this.wb_capture_date_part = '';
  }
  this.initBadPrefixes(this.wb_replay_prefix);
  this.initCookiePreset();
};

/**
 * Applies an override to Math.seed and Math.random using the supplied
 * seed in order to ensure that random numbers are deterministic during
 * replay
 * @param {string} seed
 */
Wombat.prototype.initSeededRandom = function(seed) {
  // Adapted from:
  // http://indiegamr.com/generate-repeatable-random-numbers-in-js/
  this.$wbwindow.Math.seed = parseInt(seed);
  var wombat = this;
  this.$wbwindow.Math.random = function random() {
    wombat.$wbwindow.Math.seed =
      (wombat.$wbwindow.Math.seed * 9301 + 49297) % 233280;
    return wombat.$wbwindow.Math.seed / 233280;
  };
};

/**
 * Applies overrides to history.pushState and history.replaceState in order
 * to ensure that URLs used for browser history manipulation are rewritten.
 * Also adds a `popstate` listener to window of the browser context wombat is in
 * in order to ensure that actual top (archive top frame containing the replay iframe)
 * browser history is updated IFF the history manipulation happens in the replay top
 */
Wombat.prototype.initHistoryOverrides = function() {
  this.overrideHistoryFunc('pushState');
  this.overrideHistoryFunc('replaceState');
  var wombat = this;
  this.$wbwindow.addEventListener('popstate', function(event) {
    wombat.sendHistoryUpdate(
      wombat.$wbwindow.WB_wombat_location.href,
      wombat.$wbwindow.document.title
    );
  });
};

/**
 * If cookie preset if passed in via wb_info, set parse and set cookies on the document
 */
Wombat.prototype.initCookiePreset = function() {
  if (this.wb_info.presetCookie) {
    var splitCookies = this.wb_info.presetCookie.split(';');
    for (var i = 0; i < splitCookies.length; i++) {
      this.$wbwindow.document.cookie =
        splitCookies[i].trim() + '; Path=' + this.rewriteUrl('./', true);
    }
  }
};

/**
 * Applies overrides to the XMLHttpRequest.open and XMLHttpRequest.responseURL
 * in order to ensure URLs are rewritten.
 *
 * Applies an override to window.fetch in order to rewrite URLs and URLs of
 * the supplied Request objects used as arguments to fetch.
 *
 * Applies overrides to window.Request, window.Response, window.EventSource,
 * and window.WebSocket in order to ensure URLs they operate on are rewritten.
 *
 * @see https://xhr.spec.whatwg.org/
 * @see https://fetch.spec.whatwg.org/
 * @see https://html.spec.whatwg.org/multipage/web-sockets.html#websocket
 * @see https://html.spec.whatwg.org/multipage/server-sent-events.html#the-eventsource-interface
 */
Wombat.prototype.initHTTPOverrides = function() {
  var wombat = this;

  // responseURL override
  this.overridePropExtract(
    this.$wbwindow.XMLHttpRequest.prototype,
    'responseURL'
  );

  var convertToGet = !!this.wb_info.convert_post_to_get;

  if (!this.wb_info.isSW && !convertToGet) {
    if (this.$wbwindow.XMLHttpRequest.prototype.open) {
      var origXMLHttpOpen = this.$wbwindow.XMLHttpRequest.prototype.open;
      this.utilFns.XHRopen = origXMLHttpOpen;
      this.utilFns.XHRsend = this.$wbwindow.XMLHttpRequest.prototype.send;
      this.$wbwindow.XMLHttpRequest.prototype.open = function open(
        method,
        url,
        async,
        user,
        password
      ) {
        var rwURL = !this._no_rewrite ? wombat.rewriteUrl(url) : url;
        var openAsync = true;
        if (async != null && !async) openAsync = false;
        origXMLHttpOpen.call(this, method, rwURL, openAsync, user, password);
        if (!wombat.startsWith(rwURL, 'data:')) {
          this.setRequestHeader('X-Pywb-Requested-With', 'XMLHttpRequest');
        }
      };
    }
  } else {
    var origOpen = this.$wbwindow.XMLHttpRequest.prototype.open;
    var origSetRequestHeader = this.$wbwindow.XMLHttpRequest.prototype
      .setRequestHeader;
    var origSend = this.$wbwindow.XMLHttpRequest.prototype.send;
    this.utilFns.XHRopen = origOpen;
    this.utilFns.XHRsend = origSend;

    this.$wbwindow.XMLHttpRequest.prototype.open = function() {
      this.__WB_xhr_open_arguments = arguments;
      this.__WB_xhr_headers = new Headers();
    };

    this.$wbwindow.XMLHttpRequest.prototype.setAttributionReporting = function() {};

    this.$wbwindow.XMLHttpRequest.prototype.setRequestHeader = function(
      name,
      value
    ) {
      this.__WB_xhr_headers.set(name, value);
    };

    var wombat = this;

    var needSyncXHRCache =
      this.wb_info.isSW && navigator.userAgent.indexOf('Firefox') === -1;

    if (needSyncXHRCache) {
      this.syncXHRCachePending = new Set();
    }

    this.$wbwindow.XMLHttpRequest.prototype.send = async function(value) {
      if (
        convertToGet &&
        (this.__WB_xhr_open_arguments[0] === 'POST' ||
          this.__WB_xhr_open_arguments[0] === 'PUT')
      ) {
        var request = {
          url: this.__WB_xhr_open_arguments[1],
          method: this.__WB_xhr_open_arguments[0],
          headers: this.__WB_xhr_headers,
          postData: value
        };

        if (postToGetUrl(request)) {
          this.__WB_xhr_open_arguments[1] = request.url;
          this.__WB_xhr_open_arguments[0] = 'GET';
          value = null;
        }
      }

      const orig_url = this.__WB_xhr_open_arguments[1];

      if (!this._no_rewrite) {
        this.__WB_xhr_open_arguments[1] = wombat.rewriteUrl(
          this.__WB_xhr_open_arguments[1]
        );
      }

      // sync mode: disable unless Firefox
      // sync xhr with service workers supported only in FF at the moment
      // https://wpt.fyi/results/service-workers/service-worker/fetch-request-xhr-sync.https.html
      if (
        needSyncXHRCache &&
        this.__WB_xhr_open_arguments.length > 2 &&
        !this.__WB_xhr_open_arguments[2]
      ) {
        console.warn(
          'wombat.js: Sync XHR not supported in SW-based replay in this browser, attempt to fetch async and store as data: URI for reuse'
        );

        const sync_xhr = new SyncXHRCache(
          wombat,
          orig_url,
          this.__WB_xhr_open_arguments,
          this.__WB_xhr_headers
        );

        if (!sync_xhr.addCacheOverride(this)) {
          function xhrResponseOverride(obj, attr) {
            var orig_getter = wombat.getOrigGetter(obj, attr);

            const getter = () => {
              sync_xhr.reloadIfNeeded();
              return orig_getter.call(this);
            };

            const setter = value => {
              return orig_setter.call(this, value);
            };

            wombat.defProp(obj, attr, setter, getter);
          }

          xhrResponseOverride(this, 'response');
          xhrResponseOverride(this, 'responseText');
          xhrResponseOverride(this, 'responseXML');
          return;
        }
      }

      origOpen.apply(this, this.__WB_xhr_open_arguments);

      if (!wombat.startsWith(this.__WB_xhr_open_arguments[1], 'data:')) {
        for (const [name, value] of this.__WB_xhr_headers.entries()) {
          origSetRequestHeader.call(this, name, value);
        }

        origSetRequestHeader.call(
          this,
          'X-Pywb-Requested-With',
          'XMLHttpRequest'
        );
      }

      return origSend.call(this, value);
    };
  }

  if (this.$wbwindow.fetch) {
    var orig_fetch = this.$wbwindow.fetch;
    this.$wbwindow.fetch = function fetch(input, init_opts) {
      var request;

      if (input instanceof Request) {
        var new_url = wombat.rewriteUrl(input.url);
        input.__WB_no_unrewrite = true;
        if (new_url === input.url) {
          request = input;
        } else {
          request = new Request(new_url, input);
        }
        delete input.__WB_no_unrewrite;
      } else {
        // convert a POST (or other non-GET) made via plain fetch(url, init)
        // to a GET the same way the XHR override already does, by appending
        // the request body as a query string via postToGetUrl(). A Request
        // object passed to fetch() is instead converted by the Request
        // override below, before it ever reaches this branch.
        if (convertToGet) {
          var fetchMethod = (init_opts && init_opts.method) || 'GET';

          if (fetchMethod !== 'GET') {
            var fetchPostReq = {
              url: input.toString(),
              method: fetchMethod,
              headers: new Headers(init_opts && init_opts.headers),
              postData: init_opts && init_opts.body
            };

            if (postToGetUrl(fetchPostReq)) {
              input = fetchPostReq.url;
              init_opts = Object.assign({}, init_opts, {
                method: 'GET',
                body: undefined
              });
            }
          }
        }

        input = wombat.rewriteUrl(input.toString());
        request = new Request(input, init_opts);
      }

      return orig_fetch.call(wombat.proxyToObj(this), request);
    };
  }

  if (this.$wbwindow.fetchLater) {
    this.$wbwindow.fetchLater = function(input, init_opts) {
      return { activated: false };
    };
  }

  if (this.$wbwindow.Request && this.$wbwindow.Request.prototype) {
    var orig_request = this.$wbwindow.Request;
    this.$wbwindow.Request = (function(Request_) {
      return function Request(input, init_opts) {
        wombat.domConstructorErrorChecker(this, 'Request', arguments);
        var newInitOpts = init_opts || {};
        var newInput = input;
        var inputType = typeof input;

        // convert a POST (or other non-GET) Request to a GET the same way
        // the XHR and fetch() overrides do, before any URL rewriting, so
        // the conversion (and the fuzzy/rewrite rules applied to its
        // result) sees the original, pre-rewrite URL.
        if (convertToGet) {
          var ctorMethod =
            newInitOpts.method ||
            (input && typeof input === 'object' && input.method) ||
            'GET';

          if (ctorMethod !== 'GET') {
            var ctorUrl =
              inputType === 'string'
                ? input
                : input && input.url
                ? input.url
                : input && input.href
                ? input.toString()
                : null;

            if (ctorUrl !== null) {
              var ctorPostReq = {
                url: ctorUrl,
                method: ctorMethod,
                headers: new Headers(
                  newInitOpts.headers ||
                    (input && typeof input === 'object' && input.headers)
                ),
                postData: newInitOpts.body
              };

              if (postToGetUrl(ctorPostReq)) {
                input =
                  inputType === 'string'
                    ? ctorPostReq.url
                    : new Request_(ctorPostReq.url, input);
                newInitOpts = Object.assign({}, newInitOpts, {
                  method: 'GET',
                  body: undefined
                });
              }
            }
          }
        }

        switch (inputType) {
          case 'string':
            newInput = wombat.rewriteUrl(input);
            break;
          case 'object':
            newInput = input;
            if (input.url) {
              var new_url = wombat.rewriteUrl(input.url);
              if (new_url !== input.url) {
                // not much we can do here Request.url is read only
                // https://developer.mozilla.org/en-US/docs/Web/API/Request/url
                newInput = new Request_(new_url, input);
              }
            } else if (input.href) {
              // it is likely that input is either window.location or window.URL
              newInput = wombat.rewriteUrl(input.toString(), true);
            }
            break;
        }
        let unrwSet = false;
        // make a duplicate object to override referrer
        if (newInitOpts && newInitOpts.referrer) {
          var newReferrer = wombat.rewriteUrl(newInitOpts.referrer);
          if (newReferrer !== newInitOpts.referrer) {
            if (newInitOpts instanceof Request) {
              newInitOpts.__WB_no_unrewrite = true;
              unrwSet = true;
            } else {
              newInitOpts.referrer = newReferrer;
            }
          }
        }

        var request = new Request_(newInput, newInitOpts);
        if (unrwSet) {
          delete newInitOpts.__WB_no_unrewrite;
        }
        return request;
      };
    })(this.$wbwindow.Request);

    this.$wbwindow.Request.prototype = orig_request.prototype;
    Object.defineProperty(this.$wbwindow.Request.prototype, 'constructor', {
      value: this.$wbwindow.Request
    });

    // override Request.url
    this.overridePropExtract(this.$wbwindow.Request.prototype, 'url');

    // override Request.referrer
    this.overridePropExtract(this.$wbwindow.Request.prototype, 'referrer');
  }

  if (this.$wbwindow.Response && this.$wbwindow.Response.prototype) {
    // https://developer.mozilla.org/en-US/docs/Web/API/Response/redirect
    var originalRedirect = this.$wbwindow.Response.prototype.redirect;
    this.$wbwindow.Response.prototype.redirect = function redirect(
      url,
      status
    ) {
      var rwURL = wombat.rewriteUrl(url, true, null, wombat.$wbwindow.document);
      return originalRedirect.call(this, rwURL, status);
    };

    // override Response.url
    this.overridePropExtract(this.$wbwindow.Response.prototype, 'url');
  }

  if (this.$wbwindow.EventSource && this.$wbwindow.EventSource.prototype) {
    var origEventSource = this.$wbwindow.EventSource;
    this.$wbwindow.EventSource = (function(EventSource_) {
      return function EventSource(url, configuration) {
        wombat.domConstructorErrorChecker(this, 'EventSource', arguments);
        var rwURL = url;
        if (url != null) {
          rwURL = wombat.rewriteUrl(url);
        }
        return new EventSource_(rwURL, configuration);
      };
    })(this.$wbwindow.EventSource);
    this.$wbwindow.EventSource.prototype = origEventSource.prototype;
    Object.defineProperty(this.$wbwindow.EventSource.prototype, 'constructor', {
      value: this.$wbwindow.EventSource
    });
    addToStringTagToClass(this.$wbwindow.EventSource, 'EventSource');
  }
};

/**
 * Applies an override to Element.[getAttribute, setAttribute] in order to
 * ensure that operations on properties that contain URLs are rewritten
 * @see https://www.w3.org/TR/dom/#interface-element
 */
Wombat.prototype.initElementGetSetAttributeOverride = function() {
  if (
    this.wb_opts.skip_setAttribute ||
    (!this.$wbwindow.Element || !this.$wbwindow.Element.prototype)
  ) {
    return;
  }

  var wombat = this;
  var ElementProto = this.$wbwindow.Element.prototype;

  if (ElementProto.setAttribute) {
    var orig_setAttribute = ElementProto.setAttribute;
    ElementProto._orig_setAttribute = orig_setAttribute;
    ElementProto.setAttribute = function setAttribute(name, value) {
      var rwValue = value;
      if (name && typeof rwValue === 'string') {
        var lowername = name.toLowerCase();
        if (
          this.tagName === 'LINK' &&
          lowername === 'href' &&
          rwValue.indexOf('data:text/css') === 0
        ) {
          rwValue = wombat.rewriteInlineStyle(value);
        } else if (lowername === 'style') {
          rwValue = wombat.rewriteStyle(value);
        } else if (
          lowername === 'srcset' ||
          (lowername === 'imagesrcset' && this.tagName === 'LINK')
        ) {
          rwValue = wombat.rewriteSrcset(value, this);
        } else if (lowername === 'target' && this.tagName === 'A') {
          rwValue = wombat.rewriteAttrTarget(value);
        } else {
          var shouldRW = wombat.shouldRewriteAttr(this.tagName, lowername);
          if (shouldRW) {
            wombat.removeWBOSRC(this, lowername);
            if (!this._no_rewrite) {
              rwValue = wombat.rewriteUrl(
                value,
                false,
                wombat.rwModForElement(this, lowername)
              );
            }
          }
        }
      }
      return orig_setAttribute.call(this, name, rwValue);
    };
  }

  if (ElementProto.getAttribute) {
    var orig_getAttribute = ElementProto.getAttribute;
    this.wb_getAttribute = orig_getAttribute;
    ElementProto.getAttribute = function getAttribute(name) {
      var result = orig_getAttribute.call(this, name);
      if (result === null) {
        return result;
      }
      var lowerName = name;
      if (name) {
        lowerName = name.toLowerCase();
      }
      if (wombat.shouldRewriteAttr(this.tagName, lowerName)) {
        var maybeWBOSRC = wombat.retrieveWBOSRC(this, lowerName);
        if (maybeWBOSRC) return maybeWBOSRC;
        return wombat.extractOriginalURL(result);
      } else if (
        wombat.startsWith(lowerName, 'data-') &&
        wombat.startsWithOneOf(result, wombat.wb_prefixes)
      ) {
        return wombat.extractOriginalURL(result);
      }

      return result;
    };
  }
};

/**
 * Applies an override to the getAttribute[NS] and setAttribute[NS] functions
 * of the SVGImageElement interface in order to ensure that the URLs of the
 * href and xlink:href properties are rewritten
 */
Wombat.prototype.initSvgImageOverrides = function() {
  if (!this.$wbwindow.SVGImageElement) {
    return;
  }
  var svgImgProto = this.$wbwindow.SVGImageElement.prototype;

  var orig_getAttr = svgImgProto.getAttribute;
  var orig_getAttrNS = svgImgProto.getAttributeNS;
  var orig_setAttr = svgImgProto.setAttribute;
  var orig_setAttrNS = svgImgProto.setAttributeNS;
  var wombat = this;

  svgImgProto.getAttribute = function getAttribute(name) {
    var value = orig_getAttr.call(this, name);
    if (name.indexOf('xlink:href') >= 0 || name === 'href') {
      return wombat.extractOriginalURL(value);
    }
    return value;
  };

  svgImgProto.getAttributeNS = function getAttributeNS(ns, name) {
    var value = orig_getAttrNS.call(this, ns, name);
    if (name.indexOf('xlink:href') >= 0 || name === 'href') {
      return wombat.extractOriginalURL(value);
    }
    return value;
  };

  svgImgProto.setAttribute = function setAttribute(name, value) {
    var rwValue = value;
    if (name.indexOf('xlink:href') >= 0 || name === 'href') {
      rwValue = wombat.rewriteUrl(value);
    }
    return orig_setAttr.call(this, name, rwValue);
  };

  svgImgProto.setAttributeNS = function setAttributeNS(ns, name, value) {
    var rwValue = value;
    if (name.indexOf('xlink:href') >= 0 || name === 'href') {
      rwValue = wombat.rewriteUrl(value);
    }
    return orig_setAttrNS.call(this, ns, name, rwValue);
  };
};

/**
 * Applies an override to document.createElementNS in order to ensure that the
 * nameSpaceURI argument is un-rewritten
 */
Wombat.prototype.initCreateElementNSFix = function() {
  if (
    !this.$wbwindow.document.createElementNS ||
    !this.$wbwindow.Document.prototype.createElementNS
  ) {
    return;
  }
  var orig_createElementNS = this.$wbwindow.document.createElementNS;
  var wombat = this;

  var createElementNS = function createElementNS(namespaceURI, qualifiedName) {
    return orig_createElementNS.call(
      wombat.proxyToObj(this),
      wombat.extractOriginalURL(namespaceURI),
      qualifiedName
    );
  };

  this.$wbwindow.Document.prototype.createElementNS = createElementNS;
  this.$wbwindow.document.createElementNS = createElementNS;
};

/**
 * Applies an override to document.querySelector()
 * to override exact/prefix 'src' / 'href' queries
 */
Wombat.prototype.initQuerySelectorOverride = function() {
  if (
    !this.$wbwindow.document.querySelector ||
    !this.$wbwindow.Document.prototype.querySelector
  ) {
    return;
  }

  function rewriteQuery(query) {
    if (typeof query === 'string') {
      try {
        query = query.replace(
          /((?:^|\s)\b\w+\[(?:src|href|data-href))[\^]?(=['"]?(?:https?[:])?\/\/)/,
          '$1*$2'
        );
      } catch (e) {
        // ignore
      }
    }

    return query;
  }

  var wombat = this;

  var orig_QS = this.$wbwindow.document.querySelector;

  var querySelector = function(query) {
    return orig_QS.call(wombat.proxyToObj(this), rewriteQuery(query));
  };

  var orig_QSA = this.$wbwindow.document.querySelectorAll;

  var querySelectorAll = function(query) {
    return orig_QSA.call(wombat.proxyToObj(this), rewriteQuery(query));
  };

  this.$wbwindow.Document.prototype.querySelector = querySelector;
  this.$wbwindow.document.querySelector = querySelector;

  this.$wbwindow.Document.prototype.querySelectorAll = querySelectorAll;
  this.$wbwindow.document.querySelectorAll = querySelectorAll;
};

/**
 * Applies an override to Element.insertAdjacentHTML in order to ensure
 * that the strings of HTML to be inserted are rewritten and to
 * Element.insertAdjacentElement in order to ensure that the Elements to
 * be inserted are rewritten
 */
Wombat.prototype.initInsertAdjacentElementHTMLOverrides = function() {
  var Element = this.$wbwindow.Element;
  if (!Element || !Element.prototype) return;
  var elementProto = Element.prototype;
  var rewriteFn = this.rewriteInsertAdjHTMLOrElemArgs;
  if (elementProto.insertAdjacentHTML) {
    var origInsertAdjacentHTML = elementProto.insertAdjacentHTML;
    elementProto.insertAdjacentHTML = function insertAdjacentHTML(
      position,
      text
    ) {
      return rewriteFn(this, origInsertAdjacentHTML, position, text, true);
    };
  }
  if (elementProto.insertAdjacentElement) {
    var origIAdjElem = elementProto.insertAdjacentElement;
    elementProto.insertAdjacentElement = function insertAdjacentElement(
      position,
      element
    ) {
      return rewriteFn(this, origIAdjElem, position, element, false);
    };
  }
};

/**
 * Applies overrides to Node.[appendChild, insertBefore, replaceChild] and
 * [Element, DocumentFragment].[append, prepend) in order to ensure the that
 * the elements added by these functions are rewritten.
 * Also applies an override to the Node.ownerDocument, HTMLHtmlElement.parentNode,
 * and Event.target getter functions do not return a JS Proxy object used by wombat
 * @see https://www.w3.org/TR/dom/#node
 */
Wombat.prototype.initDomOverride = function() {
  var Node = this.$wbwindow.Node;
  if (Node && Node.prototype) {
    var rewriteFn = this.rewriteNodeFuncArgs;
    if (Node.prototype.appendChild) {
      var originalAppendChild = Node.prototype.appendChild;
      Node.prototype.appendChild = function appendChild(newNode, oldNode) {
        return rewriteFn(this, originalAppendChild, newNode, oldNode);
      };
    }
    if (Node.prototype.insertBefore) {
      var originalInsertBefore = Node.prototype.insertBefore;
      Node.prototype.insertBefore = function insertBefore(newNode, oldNode) {
        return rewriteFn(this, originalInsertBefore, newNode, oldNode);
      };
    }
    if (Node.prototype.replaceChild) {
      var originalReplaceChild = Node.prototype.replaceChild;
      Node.prototype.replaceChild = function replaceChild(newNode, oldNode) {
        return rewriteFn(this, originalReplaceChild, newNode, oldNode);
      };
    }
    this.overridePropToProxy(Node.prototype, 'ownerDocument');
    this.overridePropToProxy(
      this.$wbwindow.HTMLHtmlElement.prototype,
      'parentNode'
    );
    this.overridePropToProxy(this.$wbwindow.Event.prototype, 'target');

    // getRootNode() override
    var orig_getRootNode = Node.prototype.getRootNode;
    var wombat = this;

    Node.prototype.getRootNode = function() {
      return wombat.objToProxy(orig_getRootNode.call(this));
    };
  }

  if (this.$wbwindow.Element && this.$wbwindow.Element.prototype) {
    this.overrideParentNodeAppendPrepend(this.$wbwindow.Element);
    this.overrideChildNodeInterface(this.$wbwindow.Element, false);
  }

  if (
    this.$wbwindow.DocumentFragment &&
    this.$wbwindow.DocumentFragment.prototype
  ) {
    this.overrideParentNodeAppendPrepend(this.$wbwindow.DocumentFragment);
  }
};

/**
 * Applies overrides to document.referrer, document.origin, document.domain, and
 * window.origin in order to ensure their getters and setters behave as expected
 * on the live web
 * @param {Document} $document
 */
Wombat.prototype.initDocOverrides = function($document) {
  if (!Object.defineProperty) return;

  // referrer
  this.overrideReferrer($document);

  // origin
  this.defGetterProp($document, 'origin', function origin() {
    return this.WB_wombat_location.origin;
  });
  // https://developer.mozilla.org/en-US/docs/Web/API/WindowOrWorkerGlobalScope/origin, chrome 59+ and ff 54+
  this.defGetterProp(this.$wbwindow, 'origin', function origin() {
    return this.WB_wombat_location.origin;
  });

  var wombat = this;
  // domain
  var domain_setter = function domain(val) {
    var loc = this.WB_wombat_location;
    if (loc && wombat.endsWith(loc.hostname, val)) {
      this.__wb_domain = val;
    }
  };

  var domain_getter = function domain() {
    return this.__wb_domain || this.WB_wombat_location.hostname;
  };

  this.defProp($document, 'domain', domain_setter, domain_getter);
};

/**
 * Apples overrides to document.[write, writeln, open, close] in order
 * to ensure that the values they operate on or create are rewritten and
 * wombat is initialized in the new documents/windows.
 * @see https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html
 * @see https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html#dom-document-open-window
 * @see https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html#dom-document-close
 * @see https://html.spec.whatwg.org/multipage/dom.html#dom-document-body
 */
Wombat.prototype.initDocWriteOpenCloseOverride = function() {
  if (!this.$wbwindow.DOMParser) {
    return;
  }

  // for both document.write and document.writeln, all arguments are treated as a string and concatenated together
  // https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html

  var DocumentProto = this.$wbwindow.Document.prototype;
  var $wbDocument = this.$wbwindow.document;

  this._writeBuff = '';

  var wombat = this;

  function isSWLoad() {
    return wombat.wb_info.isSW && wombat.$wbwindow.frameElement;
  }

  function prepForWrite(args) {
    var string;

    if (args.length === 0) {
      return '';
    }

    if (args.length === 1) {
      string = args[0];
    } else {
      // use Array.join rather than Array.apply because join works with array like objects
      string = Array.prototype.join.call(args, '');
    }

    return string;
  }

  /**
   * Rewrite the arguments supplied to document.[write, writeln] in order
   * to ensure that the string of HTML is rewritten
   * @param {Object} fnThis
   * @param {function} originalFn
   * @param {Object} rewritten string
   */
  function docWrite(fnThis, originalFn, string) {
    var win = wombat.$wbwindow;
    var thisObj = wombat.proxyToObj(fnThis);

    if (fnThis.readyState === 'loading') {
      // skip if seems to be part of an open comment
      // if an open comment exists after end of comment (or -1)
      if (string && string.indexOf('<!--') > string.indexOf('-->')) {
        return originalFn.call(thisObj, string);
      }
    }

    if (
      isSWLoad() ||
      (fnThis.readyState === 'loading' && wombat.wb_info.injectDocClose)
    ) {
      wombat._writeBuff += string;
      return;
    }

    string = wombat.rewriteHtml(string, true);
    var thisObj = wombat.proxyToObj(fnThis);
    var res = originalFn.call(thisObj, string);
    wombat.initNewWindowWombat(thisObj.defaultView);
    return res;
  }

  // Write
  var orig_doc_write = $wbDocument.write;
  var new_write = function write() {
    return docWrite(this, orig_doc_write, prepForWrite(arguments));
  };
  $wbDocument.write = new_write;
  DocumentProto.write = new_write;

  // Writeln
  var orig_doc_writeln = $wbDocument.writeln;
  var new_writeln = function writeln() {
    return docWrite(this, orig_doc_writeln, prepForWrite(arguments));
  };
  $wbDocument.writeln = new_writeln;
  DocumentProto.writeln = new_writeln;

  // Open
  var orig_doc_open = $wbDocument.open;
  var new_open = function open() {
    var thisObj = wombat.proxyToObj(this);
    var res;
    if (arguments.length === 3) {
      // we have the case where a new window will be opened
      // https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html#dom-document-open-window
      var rwUrl = wombat.rewriteUrl(arguments[0], false, 'mp_');
      res = orig_doc_open.call(thisObj, rwUrl, arguments[1], arguments[2]);
      wombat.initNewWindowWombat(res, arguments[0]);
    } else {
      res = orig_doc_open.call(thisObj);
      if (isSWLoad()) {
        // only clear writeBuff if open() cleared the document, eg. starting a new document
        if (!thisObj.documentElement) {
          wombat._writeBuff = '';
        }
      } else {
        wombat.initNewWindowWombat(thisObj.defaultView);
      }
    }
    return res;
  };

  $wbDocument.open = new_open;
  DocumentProto.open = new_open;

  // we override close in order to ensure wombat is init'd
  // https://html.spec.whatwg.org/multipage/dynamic-markup-insertion.html#dom-document-close
  var originalClose = $wbDocument.close;
  var newClose = function close() {
    var thisObj = wombat.proxyToObj(this);
    if (wombat._writeBuff) {
      // Clear the global state before calling the native orig_doc_write because
      // injectDocClose means that document.write('<script>...</script>')
      // will call this function again before the first call returns.
      const writeBuff = wombat._writeBuff;
      wombat._writeBuff = '';

      let nativeWriteReplacedDocument = false;

      // possible options here are:
      //
      // 1) initial page load: oldDocumentElement is non-null, calling write doesn't change element
      // 2) new document: doc.open(), doc.write() and then doc.close() called:
      //    oldDocumentElement is null, replaced with new document
      // 3) new document: doc.write() and doc.close() called without doc.open()
      //    oldDocumentElement is non-null old doc, replaced with new document

      // First, always call native .write() and .close() as sync code may attempt to access
      // then new document after .close()
      const oldDocumentElement = thisObj.documentElement;
      orig_doc_write.call(thisObj, wombat.rewriteHtml(writeBuff, true));
      nativeWriteReplacedDocument =
        thisObj.documentElement !== oldDocumentElement;

      // Chromium and sometimes Firefox have an issue where it does not route requests from replaced
      // iframe documents to the service worker, so as a workaround if
      // document.write() or document.open() replaced the document we create a
      // blob URL from the buffer contents and navigate the iframe to it.
      if (isSWLoad() && nativeWriteReplacedDocument) {
        wombat.blobUrlForIframe(wombat.$wbwindow.frameElement, writeBuff);

        const doc = this;

        try {
          // catch any sync changes to doc being replaced, and create updated blob
          if (doc.documentElement) {
            const m = new wombat.$wbwindow.MutationObserver((mut, obs) => {
              wombat.blobUrlForIframe(
                wombat.$wbwindow.frameElement,
                doc.documentElement.outerHTML
              );
            });
            m.observe(doc.documentElement, { childList: true, subtree: true });
          }
        } catch (e) {
          // ignore
        }
      }
      return;
    }
    wombat.initNewWindowWombat(thisObj.defaultView);
    if (originalClose.__WB_orig_apply) {
      return originalClose.__WB_orig_apply(thisObj, arguments);
    }
    return originalClose.apply(thisObj, arguments);
  };

  $wbDocument.close = newClose;
  DocumentProto.close = newClose;

  // we override the setter for document.body because it is settable
  // to either an instance of HTMLBodyElement or HTMLFrameSetElement and
  // there are ways to get un-rewritten elements into replay we must allow
  // https://html.spec.whatwg.org/multipage/dom.html#dom-document-body
  var oBodyGetter = this.getOrigGetter(DocumentProto, 'body');
  var oBodySetter = this.getOrigSetter(DocumentProto, 'body');
  if (oBodyGetter && oBodySetter) {
    this.defProp(
      DocumentProto,
      'body',
      function body(newBody) {
        if (
          newBody &&
          (newBody instanceof HTMLBodyElement ||
            newBody instanceof HTMLFrameSetElement)
        ) {
          wombat.rewriteElemComplete(newBody);
        }
        return oBodySetter.call(wombat.proxyToObj(this), newBody);
      },
      oBodyGetter
    );
  }
};

/**
 * Inits wombat in the supplied iframe
 * @param {HTMLIFrameElement} iframe
 */
Wombat.prototype.initIframeWombat = function(iframe) {
  var win;

  if (iframe._get_contentWindow) {
    win = iframe._get_contentWindow.call(iframe); // eslint-disable-line no-useless-call
  } else {
    win = iframe.contentWindow;
  }

  try {
    if (!win || win === this.$wbwindow || win._skip_wombat || win._wb_wombat) {
      return;
    }
  } catch (e) {
    return;
  }

  var src = iframe.src;
  //var src = this.wb_getAttribute.call(iframe, 'src');

  this.initNewWindowWombat(win, src);
};

/**
 * Initializes wombat in the supplied window IFF the src URL of the window is
 * not the empty string, about:blank, or a "javascript:" URL
 * @param {Window} win
 * @param {string} [src] unrewritten url
 */
Wombat.prototype.initNewWindowWombat = function(win, src) {
  var fullWombat = false;

  if (!win || win._wb_wombat) return;

  if (
    !src ||
    src === '' ||
    this.startsWithOneOf(src, ['about:blank', 'javascript:'])
  ) {
    fullWombat = true;
  }

  if (!fullWombat && this.wb_info.isSW) {
    var origURL = this.extractOriginalURL(src);
    if (
      origURL === 'about:blank' ||
      origURL.startsWith('srcdoc:') ||
      origURL.startsWith('blob:')
    ) {
      fullWombat = true;
    }
  }

  if (fullWombat) {
    // win._WBWombat = wombat_internal(win);
    // win._wb_wombat = new win._WBWombat(wb_info);
    var newInfo = {};
    Object.assign(newInfo, this.wb_info);
    var wombat = new Wombat(win, newInfo);
    win._wb_wombat = wombat.wombatInit();
  } else {
    // These should get overridden when content is loaded, but just in case...
    // win._WB_wombat_location = win.location;
    // win.document.WB_wombat_location = win.document.location;
    // win._WB_wombat_top = $wbwindow.WB_wombat_top;

    this.initProtoPmOrigin(win);
    this.initPostMessageOverride(win);
    this.initMessageEventOverride(win);
    this.initCheckThisFunc(win);
    this.initImportWrapperFunc(win);
  }
};

/**
 * Applies an override to either window.[setTimeout, setInterval] functions
 * in order to ensure that usage such as [setTimeout|setInterval]('document.location.href = "xyz.com"', time)
 * behaves as expected during replay.
 *
 * In this case the supplied string is eval'd in the current context skipping
 * the surrounding scope
 */
Wombat.prototype.initTimeoutIntervalOverrides = function() {
  var rewriteFn = this.rewriteSetTimeoutInterval;
  if (this.$wbwindow.setTimeout && !this.$wbwindow.setTimeout.__$wbpatched$__) {
    var originalSetTimeout = this.$wbwindow.setTimeout;
    this.$wbwindow.setTimeout = function setTimeout() {
      return rewriteFn(this, originalSetTimeout, arguments);
    };
    this.$wbwindow.setTimeout.__$wbpatched$__ = true;
  }

  if (
    this.$wbwindow.setInterval &&
    !this.$wbwindow.setInterval.__$wbpatched$__
  ) {
    var originalSetInterval = this.$wbwindow.setInterval;
    this.$wbwindow.setInterval = function setInterval() {
      return rewriteFn(this, originalSetInterval, arguments);
    };
    this.$wbwindow.setInterval.__$wbpatched$__ = true;
  }
};

/**
 * Applies an overrides to the constructor of window.[Worker, SharedWorker] in
 * order to ensure that the URL argument is rewritten.
 *
 * Applies an override to ServiceWorkerContainer.register in order to ensure
 * that the URLs used in ServiceWorker registration are rewritten.
 *
 * Applies an override to Worklet.addModule in order to ensure that URL
 * to the worklet module is rewritten
 * @see https://html.spec.whatwg.org/multipage/workers.html
 * @see https://w3c.github.io/ServiceWorker/
 * @see https://drafts.css-houdini.org/worklets/#worklet
 */
Wombat.prototype.initWorkerOverrides = function() {
  var wombat = this;

  if (this.$wbwindow.Worker && !this.$wbwindow.Worker._wb_worker_overridden) {
    // Worker unrewrite postMessage
    var orig_worker = this.$wbwindow.Worker;
    this.$wbwindow.Worker = (function(Worker_) {
      return function Worker(url, options) {
        wombat.domConstructorErrorChecker(this, 'Worker', arguments);
        return new Worker_(wombat.rewriteWorker(url, options), options);
      };
    })(orig_worker);

    this.$wbwindow.Worker.prototype = orig_worker.prototype;
    Object.defineProperty(this.$wbwindow.Worker.prototype, 'constructor', {
      value: this.$wbwindow.Worker
    });
    this.$wbwindow.Worker._wb_worker_overridden = true;
  }

  if (
    this.$wbwindow.SharedWorker &&
    !this.$wbwindow.SharedWorker.__wb_sharedWorker_overridden
  ) {
    // per https://html.spec.whatwg.org/multipage/workers.html#sharedworker
    var oSharedWorker = this.$wbwindow.SharedWorker;
    this.$wbwindow.SharedWorker = (function(SharedWorker_) {
      return function SharedWorker(url, options) {
        wombat.domConstructorErrorChecker(this, 'SharedWorker', arguments);
        return new SharedWorker_(wombat.rewriteWorker(url, options), options);
      };
    })(oSharedWorker);

    this.$wbwindow.SharedWorker.prototype = oSharedWorker.prototype;
    Object.defineProperty(
      this.$wbwindow.SharedWorker.prototype,
      'constructor',
      {
        value: this.$wbwindow.SharedWorker
      }
    );
    this.$wbwindow.SharedWorker.__wb_sharedWorker_overridden = true;
  }

  if (
    this.$wbwindow.ServiceWorkerContainer &&
    this.$wbwindow.ServiceWorkerContainer.prototype &&
    this.$wbwindow.ServiceWorkerContainer.prototype.register
  ) {
    // https://w3c.github.io/ServiceWorker/
    var orig_register = this.$wbwindow.ServiceWorkerContainer.prototype
      .register;
    this.$wbwindow.ServiceWorkerContainer.prototype.register = function register(
      scriptURL,
      options
    ) {
      var newScriptURL = new wombat.URL(
        scriptURL,
        wombat.$wbwindow.document.baseURI
      ).href;
      var mod = wombat.getPageUnderModifier();
      if (options && options.scope) {
        options.scope = wombat.rewriteUrl(options.scope, false, mod);
      } else {
        options = { scope: wombat.rewriteUrl('/', false, mod) };
      }
      return orig_register.call(
        this,
        wombat.rewriteUrl(newScriptURL, false, 'sw_'),
        options
      );
    };
  }

  if (
    this.$wbwindow.Worklet &&
    this.$wbwindow.Worklet.prototype &&
    this.$wbwindow.Worklet.prototype.addModule &&
    !this.$wbwindow.Worklet.__wb_workerlet_overridden
  ) {
    // https://developer.mozilla.org/en-US/docs/Web/API/Worklet/addModule
    var oAddModule = this.$wbwindow.Worklet.prototype.addModule;
    this.$wbwindow.Worklet.prototype.addModule = function addModule(
      moduleURL,
      options
    ) {
      var rwModuleURL = wombat.rewriteUrl(moduleURL, false, 'js_');
      return oAddModule.call(this, rwModuleURL, options);
    };
    this.$wbwindow.Worklet.__wb_workerlet_overridden = true;
  }
};

/**
 * Applies overrides to the getter setter functions of the supplied object
 * for the properties defined in {@link Wombat#URL_PROPS} IFF
 * Object.defineProperty is defined
 * @param {Object} loc
 * @param {function} oSetter
 * @param {function} oGetter
 */
Wombat.prototype.initLocOverride = function(loc, oSetter, oGetter) {
  var prop;
  if (Object.defineProperty) {
    for (var i = 0; i < this.URL_PROPS.length; i++) {
      prop = this.URL_PROPS[i];
      this.defProp(
        loc,
        prop,
        this.makeSetLocProp(prop, oSetter, oGetter),
        this.makeGetLocProp(prop, oGetter),
        true
      );
    }
  }

  prop = 'maybeHref';
  this.defProp(
    loc,
    prop,
    this.makeSetLocProp(prop, oSetter, oGetter),
    this.makeGetLocProp(prop, oGetter),
    false
  );
};

/**
 * Initialized WombatLocation on the supplied window object and adds the
 * __WB_pmw function on the window, as well as, defines WB_wombat_location
 * as property on the prototype of Object and adds the _WB_wombat_location
 * and __WB_check_loc properties to the supplied window
 * @param {Window} win
 */
Wombat.prototype.initWombatLoc = function(win) {
  if (!win || (win.WB_wombat_location && win.document.WB_wombat_location)) {
    return;
  }

  // Location
  var wombat_location = new WombatLocation(win.location, this);

  var wombat = this;

  if (Object.defineProperty) {
    var setter = function(value) {
      var loc =
        this._WB_wombat_location ||
        (this.defaultView && this.defaultView._WB_wombat_location);

      if (loc) {
        loc.href = value;
      }
      win.location = wombat.rewriteUrl(value);
    };

    var getter = function() {
      return (
        this._WB_wombat_location ||
        (this.defaultView && this.defaultView._WB_wombat_location) ||
        this.location
      );
    };

    this.defProp(win.Object.prototype, 'WB_wombat_location', setter, getter);

    this.initProtoPmOrigin(win);

    win._WB_wombat_location = wombat_location;
  } else {
    win.WB_wombat_location = wombat_location;

    // Check quickly after page load
    setTimeout(this.checkAllLocations, 500);

    // Check periodically every few seconds
    setInterval(this.checkAllLocations, 500);
  }
};

/**
 * Adds the __WB_pmw property to prototype of Object and adds the
 * __WB_check_loc property to window
 * @param {Window} win
 */
Wombat.prototype.initProtoPmOrigin = function(win) {
  if (win.Object.prototype.__WB_pmw) return;

  var pm_origin = function pm_origin(origin_window) {
    this.__WB_source = origin_window;
    return this;
  };

  try {
    win.Object.defineProperty(win.Object.prototype, '__WB_pmw', {
      get: function() {
        return pm_origin;
      },
      set: function() {},
      configurable: true,
      enumerable: false
    });
  } catch (e) {}

  win.__WB_check_loc = function(loc, args) {
    if (loc instanceof Location || loc instanceof WombatLocation) {
      // args, if provided, should be the 'arguments' from calling function
      // check if the location is actually a locally passed in argument,
      // if so, don't assign to global location
      if (args) {
        for (var i = 0; i < args.length; i++) {
          if (loc === args[i]) {
            return {};
          }
        }
      }
      return this.WB_wombat_location;
    } else {
      return {};
    }
  };
};

/**
 * Add proxy object globals, assign func and 'this' wrapper, to global Object.prototype
 *
 */

Wombat.prototype.initCheckThisFunc = function(win) {
  try {
    if (!win.Object.prototype[this.WB_CHECK_THIS_FUNC]) {
      win.Object.defineProperty(win.Object.prototype, this.WB_CHECK_THIS_FUNC, {
        configutable: false,
        enumerable: false,
        value: function(thisObj) {
          try {
            return thisObj && thisObj._WB_wombat_obj_proxy
              ? thisObj._WB_wombat_obj_proxy
              : thisObj;
          } catch (e) {
            return thisObj;
          }
        }
      });
    }
  } catch (e) {}
};

Wombat.prototype.initImportWrapperFunc = function(win) {
  var wombat = this;

  const isImportMapped = url => {
    for (const map of document.querySelectorAll('script[type="importmap"]')) {
      try {
        const mapData = JSON.parse(map.textContent);
        if (mapData.imports && mapData.imports[url]) {
          return true;
        }
        if (mapData.scopes) {
          for (const scope of Object.keys(mapData.scopes)) {
            if (url.startsWith(scope)) {
              return true;
            }
          }
        }
      } catch (e) {
        // ignore
      }
    }
    return false;
  };

  win.____wb_rewrite_import__ = function(base, url) {
    if (base) {
      base = wombat.extractOriginalURL(base);
    }

    // if esm and base provided (set to import.meta.url), use that as base for imports
    if (url && base) {
      // don't do extra rewriting if importmap exists and this url
      // is already mapped
      if (!isImportMapped(url)) {
        url = new wombat.URL(url, base).href;
      }
      // non-esm single param call, url is base
    } else if (base && url === undefined) {
      url = base;
    }
    return import(
      /*webpackIgnore: true*/ wombat.rewriteUrl(url, false, 'esm_')
    );
  };
};

/**
 * Override Object.getOwnPropertyNames() to filter out special wombat-added properties
 *
 */

Wombat.prototype.overrideGetOwnPropertyNames = function(win) {
  var orig_getOwnPropertyNames = win.Object.getOwnPropertyNames;

  var removeProps = [
    this.WB_CHECK_THIS_FUNC,
    'WB_wombat_location',
    '__WB_pmw',
    'WB_wombat_top',
    'WB_wombat_eval',
    'WB_wombat_runEval'
  ];

  try {
    win.Object.defineProperty(win.Object, 'getOwnPropertyNames', {
      value: function(object) {
        var props = orig_getOwnPropertyNames(object);

        for (var i = 0; i < removeProps.length; i++) {
          var foundInx = props.indexOf(removeProps[i]);
          if (foundInx >= 0) {
            props.splice(foundInx, 1);
          }
        }

        return props;
      }
    });
  } catch (e) {
    console.log(e);
  }
};

/**
 * Adds listeners for `message` and `hashchange` to window of the browser context wombat is in
 * in order to ensure that actual top (archive top frame containing the replay iframe)
 * browser history is updated IFF the history manipulation happens in the replay top
 */
Wombat.prototype.initHashChange = function() {
  if (!this.$wbwindow.__WB_top_frame) return;

  var wombat = this;

  var receive_hash_change = function receive_hash_change(event) {
    if (!event.data || !event.data.from_top) {
      return;
    }

    var message = event.data.message;

    if (!message.wb_type) return;

    if (message.wb_type === 'outer_hashchange') {
      if (wombat.$wbwindow.location.hash != message.hash) {
        wombat.$wbwindow.location.hash = message.hash;
      }
    }
  };

  var send_hash_change = function send_hash_change() {
    var message = {
      wb_type: 'hashchange',
      hash: wombat.$wbwindow.location.hash
    };

    wombat.sendTopMessage(message);
  };

  this.$wbwindow.addEventListener('message', receive_hash_change);

  this.$wbwindow.addEventListener('hashchange', send_hash_change);
};

/**
 * Overrides window.postMessage in order to ensure that messages sent
 * via this function are routed to the correct window, especially that
 * messages sent to the "top frame" do not go to archive top but replay top.
 *
 * This function also applies an override to EventTarget.[addEventListener, removeEventListener]
 * to ensure that listening to events behaves correctly during replay.
 *
 * This function is the place where the `onmessage` and `onstorage` setter functions
 * are overridden.
 * @param {Window} $wbwindow
 */
Wombat.prototype.initPostMessageOverride = function($wbwindow) {
  if (!$wbwindow.postMessage || $wbwindow.__orig_postMessage) {
    return;
  }

  var orig = $wbwindow.postMessage;
  var wombat = this;

  $wbwindow.__orig_postMessage = orig;

  // use this_obj.__WB_source not window to fix google calendar embeds, pm_origin sets this.__WB_source
  var postmessage_rewritten = function postMessage(
    message,
    targetOrigin_or_options,
    transfer,
    from_top
  ) {
    var from;
    var src_id;
    var this_obj = wombat.proxyToObj(this);
    if (!this_obj) {
      this_obj = $wbwindow;
      this_obj.__WB_source = $wbwindow;
    }
    if (this_obj.__WB_source && this_obj.__WB_source.WB_wombat_location) {
      var source = this_obj.__WB_source;

      from = source.WB_wombat_location.origin;
      if (!this_obj.__WB_win_id) {
        this_obj.__WB_win_id = {};
        this_obj.__WB_counter = 0;
      }

      if (!source.__WB_id) {
        var id = this_obj.__WB_counter;
        source.__WB_id = id + source.WB_wombat_location.href;
        this_obj.__WB_counter += 1;
      }
      this_obj.__WB_win_id[source.__WB_id] = source;

      src_id = source.__WB_id;

      this_obj.__WB_source = undefined;
    } else {
      from = window.WB_wombat_location.origin;
    }

    var targetOrigin;

    if (typeof targetOrigin_or_options === 'object') {
      targetOrigin = targetOrigin_or_options.targetOrigin;
      transfer = targetOrigin_or_options.transfer;
    } else {
      targetOrigin = targetOrigin_or_options;
    }

    var to_origin = targetOrigin;

    // if passed in origin is the replay (rewriting missed somewhere?)
    // set origin to current 'from' origin
    if (to_origin === this_obj.location.origin) {
      to_origin = from;
    }

    var new_message = {
      from: from,
      to_origin: to_origin,
      src_id: src_id,
      message: message,
      from_top: from_top
    };

    // set to 'real' origin if not '*'
    if (targetOrigin !== '*') {
      // if target origin is null (about:blank) or empty, don't pass event at all
      // as it would never succeed
      if (
        this_obj.location.origin === 'null' ||
        this_obj.location.origin === ''
      ) {
        return;
      }
      // set to actual (rewritten) origin
      targetOrigin = this_obj.location.origin;
    }

    // console.log(`Sending ${from} -> ${to_origin} (${targetOrigin}) ${message}`);

    return orig.call(this_obj, new_message, targetOrigin, transfer);
  };

  $wbwindow.postMessage = postmessage_rewritten;
  $wbwindow.Window.prototype.postMessage = postmessage_rewritten;

  var eventTarget = null;
  if ($wbwindow.EventTarget && $wbwindow.EventTarget.prototype) {
    eventTarget = $wbwindow.EventTarget.prototype;
  } else {
    eventTarget = $wbwindow;
  }

  // ADD
  var _oAddEventListener = eventTarget.addEventListener;
  eventTarget.addEventListener = function addEventListener(
    type,
    listener,
    useCapture
  ) {
    var obj = wombat.proxyToObj(this);
    var rwListener;
    if (type === 'message') {
      rwListener = wombat.message_listeners.add_or_get(listener, function() {
        return wrapEventListener(listener, obj, wombat);
      });
    } else if (type === 'storage') {
      wombat.storage_listeners.add_or_get(listener, function() {
        return wrapSameOriginEventListener(listener, obj);
      });
    } else if (type === 'online' || type === 'offline') {
      // do nothing, don't allow these events
    } else {
      rwListener = listener;
    }
    if (rwListener) {
      return _oAddEventListener.call(obj, type, rwListener, useCapture);
    }
  };

  // REMOVE
  var _oRemoveEventListener = eventTarget.removeEventListener;
  eventTarget.removeEventListener = function removeEventListener(
    type,
    listener,
    useCapture
  ) {
    var obj = wombat.proxyToObj(this);
    var rwListener;

    if (type === 'message') {
      rwListener = wombat.message_listeners.remove(listener);
    } else if (type === 'storage') {
      wombat.storage_listeners.remove(listener);
    } else {
      rwListener = listener;
    }

    if (rwListener) {
      return _oRemoveEventListener.call(obj, type, rwListener, useCapture);
    }
  };

  // ONMESSAGE & ONSTORAGE
  var override_on_prop = function(onevent, wrapperFN) {
    // var orig_getter = _wombat.getOrigGetter($wbwindow, onevent)
    var orig_setter = wombat.getOrigSetter($wbwindow, onevent);

    var setter = function(value) {
      this['__orig_' + onevent] = value;
      var obj = wombat.proxyToObj(this);
      var listener = value ? wrapperFN(value, obj, wombat) : value;
      return orig_setter.call(obj, listener);
    };

    var getter = function() {
      return this['__orig_' + onevent];
    };

    wombat.defProp($wbwindow, onevent, setter, getter);
  };
  override_on_prop('onmessage', wrapEventListener);
  override_on_prop('onstorage', wrapSameOriginEventListener);
};

/**
 * Applies overrides to the MessageEvent.[target, srcElement, currentTarget, eventPhase, path, source]
 * in order to ensure they are not a JS Proxy used by wombat
 * @param {Window} $wbwindow
 */
Wombat.prototype.initMessageEventOverride = function($wbwindow) {
  if (!$wbwindow.MessageEvent || $wbwindow.MessageEvent.prototype.__extended) {
    return;
  }
  this.addEventOverride('target');
  this.addEventOverride('srcElement');
  this.addEventOverride('currentTarget');
  this.addEventOverride('eventPhase');
  this.addEventOverride('path');
  this.overridePropToProxy($wbwindow.MessageEvent.prototype, 'source');
  $wbwindow.MessageEvent.prototype.__extended = true;
};

/**
 * Applies overrides to the constructors
 *  - UIEvent
 *  - MouseEvent
 *  - TouchEvent
 *  - KeyboardEvent
 *  - WheelEvent
 *  - InputEvent
 *  - CompositionEvent
 *
 * in order to ensure the proper behavior of the events when wombat is using
 * an JS Proxy
 */
Wombat.prototype.initUIEventsOverrides = function() {
  this.overrideAnUIEvent('UIEvent');
  this.overrideAnUIEvent('MouseEvent');
  this.overrideAnUIEvent('TouchEvent');
  this.overrideAnUIEvent('FocusEvent');
  this.overrideAnUIEvent('KeyboardEvent');
  this.overrideAnUIEvent('WheelEvent');
  this.overrideAnUIEvent('InputEvent');
  this.overrideAnUIEvent('CompositionEvent');
};

/**
 * Applies an override to window.open in order to ensure the URL argument is rewritten.
 * Also applies the same override to the open function of all frames returned by
 * window.frames
 */
Wombat.prototype.initOpenOverride = function() {
  var orig = this.$wbwindow.open;

  if (this.$wbwindow.Window.prototype.open) {
    orig = this.$wbwindow.Window.prototype.open;
  }

  var wombat = this;

  var open_rewritten = function open(strUrl, strWindowName, strWindowFeatures) {
    strWindowName = wombat.rewriteAttrTarget(strWindowName);
    var rwStrUrl = wombat.rewriteUrl(strUrl, false);
    var res = orig.call(
      wombat.proxyToObj(this),
      rwStrUrl,
      strWindowName,
      strWindowFeatures
    );
    wombat.initNewWindowWombat(res, strUrl);
    return wombat.objToProxy(res);
  };

  this.$wbwindow.open = open_rewritten;

  if (this.$wbwindow.Window.prototype.open) {
    this.$wbwindow.Window.prototype.open = open_rewritten;
  }

  for (var i = 0; i < this.$wbwindow.frames.length; i++) {
    try {
      this.$wbwindow.frames[i].open = open_rewritten;
    } catch (e) {
      console.log(e);
    }
  }
};

/**
 * Rewrite 'target' for anchor tag or window.open
 */

Wombat.prototype.rewriteAttrTarget = function(target) {
  if (!this.wb_info.target_frame) {
    return target;
  }

  if (
    !target ||
    target === '_blank' ||
    target === '_parent' ||
    target === '_top'
  ) {
    return this.wb_info.target_frame;
  }

  // if target is a different name, and we are the top frame, assume intent
  // is to open a new window, and not some iframe
  // (a further check could also be to check list of iframes to see if the target matches)
  if (target && this.$wbwindow === this.$wbwindow.__WB_replay_top) {
    return this.wb_info.target_frame;
  }

  return target;
};

/**
 * Applies an override to the getter and setter functions of document.cookie
 * in order to ensure that cookies are rewritten
 */
Wombat.prototype.initCookiesOverride = function() {
  var orig_get_cookie = this.getOrigGetter(this.$wbwindow.document, 'cookie');
  var orig_set_cookie = this.getOrigSetter(this.$wbwindow.document, 'cookie');

  if (!orig_get_cookie) {
    orig_get_cookie = this.getOrigGetter(
      this.$wbwindow.Document.prototype,
      'cookie'
    );
  }
  if (!orig_set_cookie) {
    orig_set_cookie = this.getOrigSetter(
      this.$wbwindow.Document.prototype,
      'cookie'
    );
  }

  var rwCookieReplacer = function(m, fieldName, value) {
    if (fieldName.toLowerCase() === 'expires') {
      var date = new Date(value);
      // if invalid date, remove to make it a session cookie
      if (isNaN(date.getTime())) {
        return '';
      }
      var finalDate = new Date(date.getTime());
      // if expires in the past, pass through to delete,
      // otherwise remove to make it a session cookie
      if (finalDate < new Date()) {
        return 'Expires=Thu, 01 Jan 1970 00:00:00 GMT';
      }
      return '';
    } else if (fieldName.toLowerCase() === 'max-age') {
      // if max-age <= 0, pass through to delete,
      // otherwise remove age to make it a session cookie
      if (parseInt(value) <= 0) {
        return m;
      }

      return '';
    }
  };

  var wombat = this;
  var set_cookie = function cookie(value) {
    if (!value) return;
    var newValue = value.replace(wombat.cookie_expires_regex, rwCookieReplacer);
    var cookies = newValue.split(wombat.SetCookieRe);
    for (var i = 0; i < cookies.length; i++) {
      cookies[i] = wombat.rewriteCookie(cookies[i]);
    }
    return orig_set_cookie.call(wombat.proxyToObj(this), cookies.join(','));
  };

  var get_cookie = function cookie() {
    return orig_get_cookie.call(wombat.proxyToObj(this));
  };

  this.defProp(this.$wbwindow.document, 'cookie', set_cookie, get_cookie);
};

/**
 * Applies an override to navigator.[registerProtocolHandler, unregisterProtocolHandler] in order to
 * ensure that the URI argument is rewritten
 */
Wombat.prototype.initRegisterUnRegPHOverride = function() {
  var wombat = this;
  var winNavigator = this.$wbwindow.navigator;
  if (winNavigator.registerProtocolHandler) {
    var orig_registerPH = winNavigator.registerProtocolHandler;
    winNavigator.registerProtocolHandler = function registerProtocolHandler(
      protocol,
      uri,
      title
    ) {
      return orig_registerPH.call(
        this,
        protocol,
        wombat.rewriteUrl(uri),
        title
      );
    };
  }

  if (winNavigator.unregisterProtocolHandler) {
    var origUnregPH = winNavigator.unregisterProtocolHandler;
    winNavigator.unregisterProtocolHandler = function unregisterProtocolHandler(
      scheme,
      url
    ) {
      return origUnregPH.call(this, scheme, wombat.rewriteUrl(url));
    };
  }
};

Wombat.prototype.initMiscNavigatorOverrides = function() {
  if (this.$wbwindow.navigator.sendBeacon) {
    this.$wbwindow.navigator.sendBeacon = function() {
      return true;
    };
  }
  Object.defineProperty(navigator, 'onLine', { value: true });
  if (this.$wbwindow.navigator.mediaDevices) {
    this.$wbwindow.navigator.mediaDevices.setCaptureHandleConfig = function() {};
  }
  if (this.$wbwindow.navigator.getInstalledRelatedApps) {
    this.$wbwindow.navigator.getInstalledRelatedApps = function() {
      return Promise.resolve([]);
    };
  }
};

/**
 * Applies an override to the constructor of the PresentationRequest interface object
 * in order to rewrite its URL(s) arguments
 * @see https://w3c.github.io/presentation-api/#constructing-a-presentationrequest
 */
Wombat.prototype.initPresentationRequestOverride = function() {
  if (
    this.$wbwindow.PresentationRequest &&
    this.$wbwindow.PresentationRequest.prototype
  ) {
    var wombat = this;
    var origPresentationRequest = this.$wbwindow.PresentationRequest;
    this.$wbwindow.PresentationRequest = (function(PresentationRequest_) {
      return function PresentationRequest(url) {
        wombat.domConstructorErrorChecker(
          this,
          'PresentationRequest',
          arguments
        );
        var rwURL = url;
        if (url != null) {
          if (Array.isArray(rwURL)) {
            for (var i = 0; i < rwURL.length; i++) {
              rwURL[i] = wombat.rewriteUrl(rwURL[i], true, 'mp_');
            }
          } else {
            rwURL = wombat.rewriteUrl(url, true, 'mp_');
          }
        }
        return new PresentationRequest_(rwURL);
      };
    })(this.$wbwindow.PresentationRequest);
    this.$wbwindow.PresentationRequest.prototype =
      origPresentationRequest.prototype;
    Object.defineProperty(
      this.$wbwindow.PresentationRequest.prototype,
      'constructor',
      {
        value: this.$wbwindow.PresentationRequest
      }
    );
  }
};

/**
 * Applies an override that disables the pages ability to send OS native
 * notifications. Also disables the ability of the replayed page to retrieve the geolocation
 * of the view.
 *
 * This is done in order to ensure that no malicious abuse of these functions
 * can happen during replay.
 */
Wombat.prototype.initDisableNotificationsGeoLocation = function() {
  if (window.Notification) {
    window.Notification.requestPermission = function requestPermission(
      callback
    ) {
      if (callback) {
        callback('denied');
      }

      return Promise.resolve('denied');
    };
  }

  var applyOverride = function(on) {
    if (!on) return;
    if (on.getCurrentPosition) {
      on.getCurrentPosition = function getCurrentPosition(
        success,
        error,
        options
      ) {
        if (error) {
          error({ code: 2, message: 'not available' });
        }
      };
    }
    if (on.watchPosition) {
      on.watchPosition = function watchPosition(success, error, options) {
        if (error) {
          error({ code: 2, message: 'not available' });
        }
      };
    }
  };
  if (window.geolocation) {
    applyOverride(window.geolocation);
  }
  if (window.navigator.geolocation) {
    applyOverride(window.navigator.geolocation);
  }
};

/**
 * Applies an override to window.[localStorage, sessionStorage] storage in order to ensure
 * that the replayed page can use both interfaces as expected during replay.
 */
Wombat.prototype.initStorageOverride = function() {
  this.addEventOverride('storageArea', this.$wbwindow.StorageEvent.prototype);

  ThrowExceptions.yes = false;

  var initStorage = {};

  if (this.wb_info.storage) {
    try {
      initStorage = JSON.parse(this.wb_info.storage);
    } catch (e) {
      console.warn('Error parsing storage, storages not loaded');
    }
  }

  this.__sessionStorage = this.$wbwindow.sessionStorage;
  this.__localStorage = this.$wbwindow.localStorage;

  createStorage(this, 'localStorage', initStorage.local);
  createStorage(this, 'sessionStorage', initStorage.session);

  // ensure localStorage instanceof Storage works
  this.$wbwindow.Storage = Storage;
  ThrowExceptions.yes = true;
};

Wombat.prototype.initIndexedDBOverride = function() {
  if (!this.$wbwindow.IDBFactory) {
    return;
  }

  var proto = this.$wbwindow.IDBFactory.prototype;

  var prefix = 'wb-' + this.wb_orig_origin + '-';

  var orig_open = proto.open;
  proto.open = function(dbName, version) {
    return orig_open.call(this, prefix + dbName, version);
  };

  var orig_delete = proto.deleteDatabase;
  proto.delete = function(dbName) {
    return orig_delete.call(this, prefix + dbName, options);
  };

  var orig_databases = proto.databases;
  proto.databases = function() {
    var func = this;
    return new Promise(function(resolve, reject) {
      orig_databases
        .call(func)
        .then(function(dbList) {
          var keys = [];
          for (var i = 0; i < dbList.length; i++) {
            if (dbList[i].name.indexOf(prefix) === 0) {
              keys.push({
                name: dbList[i].name.substring(prefix.length),
                version: dbList[i].version
              });
            }
          }
          resolve(keys);
        })
        .catch(function(err) {
          reject(err);
        });
    });
  };
};

Wombat.prototype.initCachesOverride = function() {
  if (!this.$wbwindow.Cache) {
    return;
  }

  var proto = this.$wbwindow.Cache.prototype;

  proto.match = function() {
    return Promise.resolve(undefined);
  };

  proto.matchAll = function() {
    return Promise.resolve([]);
  };

  proto.add = function() {
    return Promise.resolve(undefined);
  };

  proto.put = function() {
    return Promise.resolve(undefined);
  };

  proto.delete = function() {
    return Promise.resolve(false);
  };

  proto.keys = function() {
    return Promise.resolve([]);
  };
};

Wombat.prototype.initCacheStorageOverride = function() {
  if (!this.$wbwindow.CacheStorage) {
    return;
  }

  // disable access to extension apis
  if (this.$wbwindow.chrome) {
    this.isChromiumExtension = !!(
      this.$wbwindow.chrome.runtime && this.$wbwindow.chrome.runtime.getURL
    );
    this.$wbwindow.chrome = {};
  }

  var proto = this.$wbwindow.CacheStorage.prototype;

  var prefix = 'wb-' + this.wb_orig_origin + '-';

  var orig_open = proto.open;
  proto.open = function(cacheName) {
    return orig_open.call(this, prefix + cacheName);
  };

  var orig_has = proto.has;
  proto.has = function(cacheName) {
    return orig_has.call(this, prefix + cacheName);
  };

  var orig_delete = proto.delete;
  proto.delete = function(cacheName) {
    return orig_delete.call(this, prefix + cacheName);
  };

  var orig_keys = proto.keys;
  proto.keys = function() {
    var func = this;
    return new Promise(function(resolve, reject) {
      orig_keys
        .call(func)
        .then(function(keyList) {
          var keys = [];
          for (var i = 0; i < keyList.length; i++) {
            if (keyList[i].indexOf(prefix) === 0) {
              keys.push(keyList[i].substring(prefix.length));
            }
          }
          resolve(keys);
        })
        .catch(function(err) {
          reject(err);
        });
    });
  };

  var orig_match = proto.match;
  proto.match = function match(request, opts) {
    var caches = this;

    return this.keys().then(function(cacheNames) {
      var match;

      return cacheNames.reduce(function(chain, cacheName) {
        return chain.then(function() {
          return (
            match ||
            caches
              .open(cacheName)
              .then(function(cache) {
                return cache.match(request, opts);
              })
              .then(function(response) {
                match = response;
                return match;
              })
          );
        });
      }, Promise.resolve());
    });
  };
};

/**
 * Initializes the wombat window JS Proxy object IFF JS Proxies are available.
 * @param {Window} $wbwindow
 * @return {Proxy<Window>}
 */
Wombat.prototype.initWindowObjProxy = function($wbwindow) {
  if (!$wbwindow.Proxy) return undefined;

  var ownProps = this.getAllOwnProps($wbwindow);
  var funCache = {};
  var wombat = this;
  var windowProxy = new $wbwindow.Proxy(
    {},
    {
      get: function(target, prop) {
        switch (prop) {
          case 'top':
            return wombat.$wbwindow.WB_wombat_top._WB_wombat_obj_proxy;
          case 'parent':
            // if at replay top, return the top object proxy
            if (wombat.$wbwindow === wombat.$wbwindow.WB_wombat_top) {
              return wombat.$wbwindow.WB_wombat_top._WB_wombat_obj_proxy;
            }
            // attempt to get the object proxy from parent, may throw if cross-origin
            try {
              var parentProxy = wombat.$wbwindow.parent._WB_wombat_obj_proxy;
              if (parentProxy) return parentProxy;
            } catch (e) {}

            // default to replay-top object proxy if all else fails
            return wombat.$wbwindow.WB_wombat_top._WB_wombat_obj_proxy;
        }
        return wombat.defaultProxyGet($wbwindow, prop, ownProps, funCache);
      },
      set: function(target, prop, value) {
        switch (prop) {
          case 'location':
            $wbwindow.WB_wombat_location = value;
            return true;
          case 'postMessage':
          case 'document':
            return true;
        }
        try {
          if (!Reflect.set(target, prop, value)) {
            return false;
          }
        } catch (e) {}
        return Reflect.set($wbwindow, prop, value);
      },
      has: function(target, prop) {
        return prop in $wbwindow;
      },
      ownKeys: function(target) {
        return Object.getOwnPropertyNames($wbwindow).concat(
          Object.getOwnPropertySymbols($wbwindow)
        );
      },
      getOwnPropertyDescriptor: function(target, key) {
        // first try the underlying object's descriptor
        // (to match defineProperty() behavior)
        var descriptor = Object.getOwnPropertyDescriptor(target, key);
        if (!descriptor) {
          descriptor = Object.getOwnPropertyDescriptor($wbwindow, key);
          // if using window's descriptor, must ensure it's configurable
          if (descriptor) {
            descriptor.configurable = true;
          }
        }
        return descriptor;
      },
      getPrototypeOf: function(target) {
        return Object.getPrototypeOf($wbwindow);
      },
      setPrototypeOf: function(target, newProto) {
        return false;
      },
      isExtensible: function(target) {
        return Object.isExtensible($wbwindow);
      },
      preventExtensions: function(target) {
        Object.preventExtensions($wbwindow);
        return true;
      },
      deleteProperty: function(target, prop) {
        var propDescriptor = Object.getOwnPropertyDescriptor($wbwindow, prop);
        if (propDescriptor === undefined) {
          return true;
        }
        if (propDescriptor.configurable === false) {
          return false;
        }
        delete target[prop];
        delete $wbwindow[prop];
        return true;
      },
      defineProperty: function(target, prop, desc) {
        var ndesc = desc || {};
        if (
          !ndesc.hasOwnProperty('value') &&
          !ndesc.hasOwnProperty('get') &&
          !ndesc.hasOwnProperty('set')
        ) {
          ndesc.value = $wbwindow[prop];
        }
        Reflect.defineProperty($wbwindow, prop, ndesc);
        return Reflect.defineProperty(target, prop, ndesc);
      }
    }
  );
  $wbwindow._WB_wombat_obj_proxy = windowProxy;
  return windowProxy;
};

/**
 * Initializes the wombat document JS Proxy object IFF JS Proxies are available.
 * This function also applies the {@link initDocOverrides} overrides regardless
 * if JS Proxies are available.
 * @param {Document} $document
 * @return {Proxy<Document>}
 */
Wombat.prototype.initDocumentObjProxy = function($document) {
  this.initDocOverrides($document);
  if (!this.$wbwindow.Proxy) return undefined;
  var funCache = {};
  var ownProps = this.getAllOwnProps($document);
  var wombat = this;
  var documentProxy = new this.$wbwindow.Proxy($document, {
    get: function(target, prop) {
      return wombat.defaultProxyGet($document, prop, ownProps, funCache);
    },
    set: function(target, prop, value) {
      if (prop === 'location') {
        $document.WB_wombat_location = value;
        return true;
      } else {
        return Reflect.set(target, prop, value);
      }
    }
  });
  $document._WB_wombat_obj_proxy = documentProxy;
  return documentProxy;
};

/**
 * Initializes and starts the auto-fetch worker IFF wbUseAFWorker is true
 */
Wombat.prototype.initAutoFetchWorker = function() {
  if (!this.wbUseAFWorker) return;
  var af = new AutoFetcher(this, {
    isTop: this.$wbwindow === this.$wbwindow.__WB_replay_top,
    workerURL:
      (this.wb_info.auto_fetch_worker_prefix || this.wb_info.static_prefix) +
      'autoFetchWorker.js?init=' +
      encodeURIComponent(
        JSON.stringify({
          mod: this.wb_info.mod,
          prefix: this.wb_abs_prefix,
          rwRe: this.wb_unrewrite_rx.source
        })
      )
  });
  this.WBAutoFetchWorker = af;
  this.$wbwindow.$WBAutoFetchWorker$ = af;
  var wombat = this;
  this.utilFns.wbSheetMediaQChecker = function checkStyle() {
    // used only for link[rel='stylesheet'] so we remove our listener
    wombat._removeEventListener(
      this,
      'load',
      wombat.utilFns.wbSheetMediaQChecker
    );
    // check no op condition
    if (this.sheet == null) return;
    // defer extraction to be nice :)
    if (wombat.WBAutoFetchWorker) {
      wombat.WBAutoFetchWorker.deferredSheetExtraction(this.sheet);
    }
  };
};

/**
 * Initializes the listener for when the document.readyState is "complete" in
 * order to send archive top the information about the title of the page and
 * have it add any favicons of the replayed page to its own markup.
 *
 * The wb_type="load" message is sent to archive top IFF the page it originates
 * is replay top
 * @param {Object} wbinfo
 */
Wombat.prototype.initTopFrameNotify = function(wbinfo) {
  var wombat = this;

  var notify_top = function notify_top(event) {
    if (!wombat.$wbwindow.__WB_top_frame) {
      var hash = wombat.$wbwindow.location.hash;
      wombat.$wbwindow.location.replace(wbinfo.top_url + hash);
      return;
    }

    if (!wombat.$wbwindow.WB_wombat_location) return;

    var url = wombat.$wbwindow.WB_wombat_location.href;

    if (
      typeof url !== 'string' ||
      url === 'about:blank' ||
      url.indexOf('javascript:') === 0
    ) {
      return;
    }

    if (
      wombat.$wbwindow.document.readyState === 'complete' &&
      wombat.wbUseAFWorker &&
      wombat.WBAutoFetchWorker
    ) {
      wombat.WBAutoFetchWorker.extractFromLocalDoc();
    }

    if (wombat.$wbwindow !== wombat.$wbwindow.__WB_replay_top) {
      return;
    }

    var icons = [];
    var hicons = wombat.$wbwindow.document.querySelectorAll(
      "link[rel*='icon']"
    );

    for (var i = 0; i < hicons.length; i++) {
      var hicon = hicons[i];
      icons.push({
        rel: hicon.rel,
        href: wombat.wb_getAttribute.call(hicon, 'href')
      });
    }

    icons.push({
      rel: 'icon',
      href: wombat.rewriteUrl('/favicon.ico')
    });

    var message = {
      icons: icons,
      url: wombat.$wbwindow.WB_wombat_location.href,
      ts: wombat.wb_info.timestamp,
      request_ts: wombat.wb_info.request_ts,
      is_live: wombat.wb_info.is_live,
      title: wombat.$wbwindow.document ? wombat.$wbwindow.document.title : '',
      readyState: wombat.$wbwindow.document.readyState,
      wb_type: 'load'
    };

    wombat.sendTopMessage(message);
  };

  if (this.$wbwindow.document.readyState === 'complete') {
    notify_top();
  } else if (this.$wbwindow.addEventListener) {
    this.$wbwindow.document.addEventListener('readystatechange', notify_top);
  } else if (this.$wbwindow.attachEvent) {
    this.$wbwindow.document.attachEvent('onreadystatechange', notify_top);
  }
};

/**
 * Initialises the _WB_replay_top and _WB_top_frame properties on window
 * @param {Window} $wbwindow
 */
Wombat.prototype.initTopFrame = function($wbwindow) {
  // proxy mode
  if (this.wb_is_proxy) {
    $wbwindow.__WB_replay_top = $wbwindow.top;
    $wbwindow.__WB_top_frame = undefined;
    this.replayTopHost = replay_top.location.host;
    this.replayTopProtocol = replay_top.location.protocol;
    return;
  }

  var next_parent = function(win) {
    try {
      if (!win) return false;
      // if no wbinfo, see if _wb_wombat was set (eg. if about:blank page)
      if (!win.wbinfo) {
        return win._wb_wombat != null;
      } else {
        // otherwise, ensure that it is not a top container frame
        return win.wbinfo.is_framed;
      }
    } catch (e) {
      return false;
    }
  };

  var replay_top = $wbwindow;
  while (replay_top.parent != replay_top && next_parent(replay_top.parent)) {
    replay_top = replay_top.parent;
  }

  $wbwindow.__WB_replay_top = replay_top;
  this.replayTopHost = replay_top.location.host;
  this.replayTopProtocol = replay_top.location.protocol;

  var real_parent = replay_top.parent;
  // Check to ensure top frame is different window and directly accessible (later refactor to support postMessage)
  if (real_parent == $wbwindow || !this.wb_info.is_framed) {
    real_parent = undefined;
  }

  if (real_parent) {
    $wbwindow.__WB_top_frame = real_parent;
    this.initFrameElementOverride($wbwindow);
  } else {
    $wbwindow.__WB_top_frame = undefined;
  }

  // if not top-replay frame and using auto-fetch workers, register listener
  // messaging here
  if (!this.wb_opts.embedded && replay_top == $wbwindow) {
    if (this.wbUseAFWorker) {
      var wombat = this;
      this.$wbwindow.addEventListener(
        'message',
        function(event) {
          if (
            event.data &&
            event.data.wb_type === 'aaworker' &&
            wombat.WBAutoFetchWorker
          ) {
            wombat.WBAutoFetchWorker.postMessage(event.data.msg);
          }
        },
        false
      );
    }
    //removed to rely on proxy object override to ensure 'parent' and 'top' overridden together
    //$wbwindow.__WB_orig_parent = $wbwindow.parent;
    //$wbwindow.parent = replay_top;
  }
};

/**
 * Applies an override to window.frameElement IFF the supplied windows
 * __WB_replay_top property is equal to the window object of the browser context
 * wombat is currently operating in
 * @param {Window} $wbwindow
 */
Wombat.prototype.initFrameElementOverride = function($wbwindow) {
  if (!Object.defineProperty) return;
  // Also try disabling frameElement directly, though may no longer be supported in all browsers
  if (
    this.proxyToObj($wbwindow.__WB_replay_top) == this.proxyToObj($wbwindow)
  ) {
    // force dark/light mode if provided and iframe element before removing access to it
    // in the top-most replay frame
    // in order for "window.matchMedia('(prefers-color-scheme: dark|light)').matches" to return
    // expected value in $wbwindow, the colorScheme must be set on parent <iframe> element
    if ($wbwindow.frameElement && this.wb_info.colorScheme) {
      const frameElement = $wbwindow.frameElement;
      frameElement.style.colorScheme = this.wb_info.colorScheme;
      $wbwindow.addEventListener('pagehide', () => {
        frameElement.style.colorScheme = '';
      });
    }

    try {
      Object.defineProperty($wbwindow, 'frameElement', {
        value: null,
        configurable: false
      });
    } catch (e) {}
  }
};

/**
 * Adds the WB_wombat_top property to the prototype of Object
 * @param {Window} $wbwindow
 */
Wombat.prototype.initWombatTop = function($wbwindow) {
  if (!Object.defineProperty) return;

  // from http://stackoverflow.com/a/6229603
  var isWindow = function isWindow(obj) {
    if (typeof window.constructor === 'undefined') {
      return obj instanceof window.constructor;
    }
    return obj.window == obj;
  };

  var getter = function top() {
    if (this.__WB_replay_top) {
      return this.__WB_replay_top;
    } else if (isWindow(this)) {
      return this;
    }
    return this.top;
  };

  var setter = function top(val) {
    this.top = val;
  };

  this.defProp($wbwindow.Object.prototype, 'WB_wombat_top', setter, getter);
};

/**
 * To quote the MDN: 'Do not ever use eval'
 */
Wombat.prototype.initEvalOverride = function() {
  var rewriteEvalArg = this.rewriteEvalArg;
  var setNoop = function() {};

  this.wrappedEval = function(evalFunc) {
    return function(arg) {
      return rewriteEvalArg(evalFunc, arg);
    };
  };

  var wombat = this;

  var runEval = function runEval(func) {
    var obj = this;

    if (obj && obj.eval && obj.eval !== eval) {
      return {
        eval: function() {
          return obj.eval.__WB_orig_apply(obj, arguments);
        }
      };
    } else {
      return {
        eval: function(arg) {
          return rewriteEvalArg(func, arg);
        }
      };
    }
  };

  // with additional global opt
  var runEval2 = function runEval(func) {
    var obj = this;

    if (obj && obj.eval && obj.eval !== eval) {
      return {
        eval: function() {
          // should have at least 2 arguments as 2 are injected
          return obj.eval.__WB_orig_apply(obj, [].slice.call(arguments, 2));
        }
      };
    } else {
      return {
        eval: function(thisObj, args, evalparam) {
          // ensure this === window
          var isGlobal = thisObj === wombat.proxyToObj(wombat.$wbwindow);
          // wrap in try/catch in the off chance case we're in strict mode, and then treat as non-global
          try {
            isGlobal = isGlobal && !args.callee.caller;
          } catch (e) {
            isGlobal = false;
          }
          return rewriteEvalArg(func, evalparam, isGlobal);
        }
      };
    }
  };

  this.defProp(
    this.$wbwindow.Object.prototype,
    'WB_wombat_runEval',
    setNoop,
    function() {
      return runEval;
    }
  );

  // for extra global eval option
  this.defProp(
    this.$wbwindow.Object.prototype,
    'WB_wombat_runEval2',
    setNoop,
    function() {
      return runEval2;
    }
  );
};

/**
 * Initialize wombat's internal state and apply all overrides
 * @return {Object}
 */
Wombat.prototype.wombatInit = function() {
  // wombat init
  this._internalInit();

  this.initCookiePreset();

  // History
  this.initHistoryOverrides();

  this.overrideReflectApply(this.$wbwindow);

  this.overrideFunctionApply(this.$wbwindow);
  this.overrideFunctionCall(this.$wbwindow);
  this.overrideFunctionBind(this.$wbwindow);

  // Doc Title
  this.initDocTitleOverride();
  this.initHashChange();

  // postMessage
  // OPT skip
  if (!this.wb_opts.skip_postmessage) {
    this.initPostMessageOverride(this.$wbwindow);
    this.initMessageEventOverride(this.$wbwindow);
  }

  // proxy check this func
  this.initCheckThisFunc(this.$wbwindow);

  // add __wb_import__ for modules
  this.initImportWrapperFunc(this.$wbwindow);

  // override getOwnPropertyNames
  this.overrideGetOwnPropertyNames(this.$wbwindow);

  this.initUIEventsOverrides();

  // write
  this.initDocWriteOpenCloseOverride();

  // eval
  this.initEvalOverride();

  // Ajax, Fetch, Request, Response, EventSource, WebSocket
  this.initHTTPOverrides();

  // Audio
  this.initAudioOverride();

  // FontFace
  this.initFontFaceOverride(this.$wbwindow);

  // Worker override (experimental)
  this.initWorkerOverrides();

  // text node overrides for js frameworks doing funky things with CSS
  this.initTextNodeOverrides();
  this.initCSSOMOverrides();

  // innerHTML & outerHTML can be overridden on prototype!
  // we must override innerHTML & outerHTML on Element otherwise un-rewritten HTML
  // can get into replay
  this.overrideHtmlAssign(this.$wbwindow.Element, 'innerHTML', true);
  this.overrideHtmlAssign(this.$wbwindow.Element, 'outerHTML', true);
  this.overrideHtmlAssignSrcDoc(
    this.$wbwindow.HTMLIFrameElement,
    'srcdoc',
    true
  );
  this.overrideHtmlAssign(this.$wbwindow.HTMLStyleElement, 'textContent');
  this.overrideShadowDom();

  // Document.URL override
  this.overridePropExtract(this.$wbwindow.Document.prototype, 'URL');
  this.overridePropExtract(this.$wbwindow.Document.prototype, 'documentURI');

  // Node.baseURI override
  this.overridePropExtract(this.$wbwindow.Node.prototype, 'baseURI');

  // Attr nodeValue and value
  this.overrideAttrProps();

  // Override dataset access and wrap in proxy
  this.overrideDataSet();

  // init insertAdjacent[Element, HTML] override
  this.initInsertAdjacentElementHTMLOverrides();

  // iframe.contentWindow and iframe.contentDocument overrides to
  // ensure _wombat is inited on the iframe $wbwindow!
  this.overrideIframeContentAccess('contentWindow');
  this.overrideIframeContentAccess('contentDocument');

  // IntersectionObserver constructor override
  this.initIntersectionObsOverride();

  // override funcs to convert first arg proxy->obj
  this.overrideFuncArgProxyToObj(this.$wbwindow.MutationObserver, 'observe');
  this.overrideFuncArgProxyToObj(
    this.$wbwindow.Node,
    'compareDocumentPosition'
  );
  this.overrideFuncArgProxyToObj(this.$wbwindow.Node, 'contains');
  this.overrideFuncArgProxyToObj(this.$wbwindow.Document, 'createTreeWalker');
  this.overrideFuncArgProxyToObj(this.$wbwindow.Document, 'evaluate', 1);
  this.overrideFuncArgProxyToObj(this.$wbwindow.Document, 'importNode');
  this.overrideFuncArgProxyToObj(
    this.$wbwindow.XSLTProcessor,
    'transformToFragment',
    1
  );

  this.overrideFuncThisProxyToObj(
    this.$wbwindow,
    'getComputedStyle',
    this.$wbwindow
  );

  this.overrideFuncThisProxyToObj(this.$wbwindow, 'clearTimeout');
  this.overrideFuncThisProxyToObj(this.$wbwindow, 'clearInterval');

  this.overrideFuncThisProxyToObj(
    this.$wbwindow.EventTarget.prototype,
    'dispatchEvent'
  );

  this.overrideDeProxyPropAssign(
    this.$wbwindow.TreeWalker.prototype,
    'currentNode'
  );

  this.initTimeoutIntervalOverrides();

  this.initQuerySelectorOverride();

  this.overrideSWAccess(this.$wbwindow);

  // setAttribute
  this.initElementGetSetAttributeOverride();

  this.initSvgImageOverrides();

  // override href and src attrs
  this.initAttrOverrides();

  // Cookies
  this.initCookiesOverride();

  // ensure namespace urls are NOT rewritten
  this.initCreateElementNSFix();

  // DOM
  // OPT skip
  if (!this.wb_opts.skip_dom) {
    this.initDomOverride();
  }

  // registerProtocolHandler override
  this.initRegisterUnRegPHOverride();
  this.initPresentationRequestOverride();

  // additional navigator. overrides
  this.initMiscNavigatorOverrides();

  // other overrides
  // proxy mode: only using these overrides

  // Random
  this.initSeededRandom(this.wb_info.wombat_sec);

  // Crypto Random
  this.initCryptoRandom();

  // set fixed pixel ratio
  this.initFixedRatio(this.wb_info.pixel_ratio || 1);

  // Date
  this.initDateOverride(this.wb_info.wombat_sec);

  // Blob
  this.initBlobOverride();

  // WebSocket
  this.initWSOverride();

  // open
  this.initOpenOverride();

  // disable notifications
  this.initDisableNotificationsGeoLocation();

  // custom storage
  this.initStorageOverride();

  // wrap caches to ensure only host sandboxed caches are available
  this.initCacheStorageOverride();
  this.initCachesOverride();

  // wraps indexeddb access to ensure only host sandboxed dbs are available
  this.initIndexedDBOverride();

  // add window and document obj proxies, if available
  this.initWindowObjProxy(this.$wbwindow);
  this.initDocumentObjProxy(this.$wbwindow.document);

  var wombat = this;
  return {
    extract_orig: this.extractOriginalURL,
    rewrite_url: this.rewriteUrl,
    watch_elem: this.watchElem,
    init_new_window_wombat: this.initNewWindowWombat,
    init_paths: this.initPaths,
    local_init: function(name) {
      var res = wombat.$wbwindow._WB_wombat_obj_proxy[name];
      if (name === 'document' && res && !res._WB_wombat_obj_proxy) {
        return wombat.initDocumentObjProxy(res) || res;
      }
      return res;
    },
    showCSPViolations: function(yesNo) {
      wombat._addRemoveCSPViolationListener(yesNo);
    }
  };
};

export default Wombat;
