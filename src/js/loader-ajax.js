(function ($, window, Drupal, drupalSettings) {

  'use strict';

  /**
   * Installs the ajax progress override on core's ajax prototype.
   *
   * Declines while core's ajax script has not run yet, and declines again once
   * the override is in place: each of the five patches stashes the method it
   * replaces under a fixed `…Original` property and resolves that property at
   * call time, so applying them twice would make each patched method its own
   * predecessor and the next ajax request would recurse until the stack ends.
   * The first stash property still being undefined is the sentinel for all
   * five, since they are installed together or not at all. It is read off the
   * prototype rather than held in a variable here, because a flag inside this
   * chunk would not survive a second copy of the chunk in the same document
   * and the prototype does.
   */
  const initAjaxOverrides = function () {
    if (typeof Drupal.Ajax === 'undefined' || typeof Drupal.Ajax.prototype.beforeSendOriginal !== 'undefined') {
      return;
    }

    /**
     * Holds an overlay when the request that built it asked to be held.
     *
     * The request asks by carrying `data-neo-loader-hold` on the element that
     * triggered it, which core's ajax object already holds; the attribute is a
     * bare marker, so presence is the whole signal and it is read with
     * hasAttribute() rather than by comparing a value. Only the loader test
     * control carries it, so every other request on every page is unaffected.
     *
     * It is asked on both progress-indicator paths because which one runs is
     * decided by a site setting the request has no say in: with "Always show
     * loader as overlay" off, a request that set no explicit progress type
     * takes the throbber path instead of the fullscreen one. A hold that lived
     * on only one path would be absent on those sites, and the control that
     * asks for it would demonstrate its subject by removing it -- the defect
     * the hold exists to fix.
     *
     * @param {Drupal.Ajax} ajax The ajax instance whose request built it.
     * @param {HTMLElement} element The overlay a matching show() returned.
     */
    const holdIfRequested = function (ajax, element) {
      if (ajax.element instanceof Element && ajax.element.hasAttribute('data-neo-loader-hold')) {
        Drupal.behaviors.neoLoader.hold(element);
      }
    };

    /**
     * Whether the request being sent pinned the named presentation.
     *
     * The request pins one by carrying `data-neo-loader-presentation` on the
     * element that triggered it -- the same element the hold is read off, read
     * the same way and for the same reason: a signal on the element is visible
     * to anything inspecting the page and joins the `data-neo-loader-*`
     * vocabulary already read off elements, which is what ADR 0005 settled for
     * the hold. Unlike the hold it carries a value, because it names one of
     * two presentations rather than asserting a single fact, and its values
     * are the names show() already takes.
     *
     * Only the loader test's inline control carries it, so no other request on
     * any page consults it and none changes behaviour.
     *
     * @param {Drupal.Ajax} ajax The ajax instance whose request built it.
     * @param {string} presentation The presentation to test for.
     *
     * @return {boolean} True when the triggering element pinned it.
     */
    const pinsPresentation = function (ajax, presentation) {
      return ajax.element instanceof Element && ajax.element.getAttribute('data-neo-loader-presentation') === presentation;
    };

    /**
     * Prepare the Ajax request before it is sent.
     *
     * @param {XMLHttpRequest} xmlhttprequest The xml httpprequest.
     * @param {object} options The options.
     * @param {object} options.extraData The option extra data.
     */
    Drupal.Ajax.prototype.beforeSendOriginal = Drupal.Ajax.prototype.beforeSend;
    Drupal.Ajax.prototype.beforeSend = function (xmlhttprequest, options) {
      if (this.$form) {
        $('body').addClass('ajax-loading');
      }
      this.beforeSendOriginal(xmlhttprequest, options);
    };

    /**
     * Overrides the throbber progress indicator.
     *
     * The throbber is inserted after the same anchor core would have used:
     * the closest `[data-drupal-ajax-container]` when the triggering element
     * sits inside one, and the triggering element otherwise. Core ships that
     * attribute on dropbuttons and on contextual-links placeholders, and a
     * badge inserted after the element rather than after the wrapper lands
     * inside one -- inside a dropbutton's own list item. Following core's
     * opt-in rather than reinventing one means anything already carrying the
     * attribute, contrib and custom markup included, gets the placement it
     * asked core for.
     *
     * The anchor is what show() is handed, so the form item the badge covers
     * is resolved from the anchor rather than from the trigger: one origin for
     * both questions, and a badge inserted after a wrapper never covers
     * something that wrapper sits inside.
     *
     * The fullscreen path resolves no anchor: it appends to `body` and has no
     * trigger to sit beside.
     *
     * This is the one path that consults "Always show loader as overlay", so
     * it is the one path a request can pin its way past: a request pinning
     * `throbber` keeps the throbber whatever the setting says, and a request
     * that pins nothing -- every request on every page but the loader test's
     * inline control -- takes the redirect exactly as before. The fullscreen
     * path below consults no setting and so needs no equivalent.
     *
     * @see Drupal.Ajax.prototype.setProgressIndicatorThrobber in misc/ajax.js
     */
    Drupal.Ajax.prototype.progressTimer = 0;
    Drupal.Ajax.prototype.setProgressIndicatorThrobberOriginal = Drupal.Ajax.prototype.setProgressIndicatorThrobber;
    Drupal.Ajax.prototype.setProgressIndicatorThrobber = function () {
      if (drupalSettings.neoLoader?.alwaysFullscreen !== false && !pinsPresentation(this, 'throbber')) {
        this.setProgressIndicatorFullscreen();
        return;
      }

      const anchor = $(this.element).closest('[data-drupal-ajax-container]')[0] || this.element;
      const message = this.progress.message && !drupalSettings.neoLoader?.hideAjaxMessage ? this.progress.message : null;
      const element = Drupal.behaviors.neoLoader.show(message, 'throbber', anchor);
      if (element) {
        $('body').addClass('ajax-loading');
        this.progress.element = $(element);
        holdIfRequested(this, element);
      }
      else {
        Drupal.Ajax.prototype.setProgressIndicatorThrobberOriginal.call(this);
      }
    };

    /**
     * Sets the fullscreen progress indicator.
     *
     * An overlay whose request asked to hold it is marked as held once it is
     * built -- see holdIfRequested(), which the throbber path above asks in
     * exactly the same place and for the same reason.
     */
    Drupal.Ajax.prototype.setProgressIndicatorFullscreenOriginal = Drupal.Ajax.prototype.setProgressIndicatorFullscreen;
    Drupal.Ajax.prototype.setProgressIndicatorFullscreen = function () {
      const message = this.progress.message && !drupalSettings.neoLoader?.hideAjaxMessage ? this.progress.message : null;
      const element = Drupal.behaviors.neoLoader.show(message, 'fullscreen', 'body');
      if (element) {
        $('body').addClass('ajax-loading');
        this.progress.element = $(element);
        holdIfRequested(this, element);
      }
      else {
        Drupal.Ajax.prototype.setProgressIndicatorFullscreenOriginal.call(this);
      }
    };

    /**
     * Transition out.
     *
     * Teardown is handed the overlay this request built — the one stashed on
     * the ajax instance when the progress indicator was set — rather than
     * being left to find one by a document-wide lookup. With a second overlay
     * on the page the lookup can resolve to an overlay belonging to another
     * request, and tearing that one down would leave this request's own on
     * screen.
     *
     * A request that built no overlay hands over nothing, takes no overlay
     * away from anything else, and falls through to core's own success path.
     * That fallthrough is what makes the module degrade to core's behaviour on
     * a page carrying no loader markup — and it is why a held overlay is
     * answered before teardown is asked anything. A held overlay is an overlay
     * that exists and is being kept, not an absent one, and routing it through
     * the fallthrough would put it on the path meant for a site with no loader
     * markup at all.
     *
     * Every path returns core's promise, which settles once the response's
     * commands have run, its stylesheets and scripts loaded first. Core waits
     * on it before it clears `ajaxing` and fires `ajaxComplete`; without it
     * both happen while the new content is still on its way.
     *
     * @return {Promise} Core's promise for the response's commands.
     */
    Drupal.Ajax.prototype.successOriginal = Drupal.Ajax.prototype.success;
    Drupal.Ajax.prototype.success = function (response, status) {
      var _this = this;
      const overlay = this.progress && this.progress.element ? $(this.progress.element)[0] : null;
      // A held request completes like any other — core's success path runs
      // once, and the response is applied — but the overlay stays. Core's
      // success removes whatever progress element it is handed, so the held
      // one is detached from the ajax instance first; the body loading class
      // stays with the overlay and leaves with it, at dismissal.
      if (overlay && Drupal.behaviors.neoLoader.isHeld(overlay)) {
        this.progress.element = null;
        return Drupal.Ajax.prototype.successOriginal.call(this, response, status);
      }
      // hide() invokes its callback before it returns.
      let commands;
      const callback = function () {
        if (_this.progress.element) {
          _this.progress.element = null;
        }
        $('body').removeClass('ajax-loading');
        commands = Drupal.Ajax.prototype.successOriginal.call(_this, response, status);
      }
      const element = overlay ? Drupal.behaviors.neoLoader.hide(callback, overlay) : null;
      return element ? commands : Drupal.Ajax.prototype.successOriginal.call(this, response, status);
    };
  };

  // Try once, immediately. This only succeeds in Neo dev mode, where the chunk
  // is served as a deferred ES module and so already runs after core's ajax
  // script; in a production build core's ajax script has not run yet and this
  // declines. It exists so the override does not depend on
  // Drupal.attachBehaviors ever being called.
  initAjaxOverrides();

  /**
   * Installs the ajax progress override on the first behaviour pass.
   *
   * The pass runs after every script in the document and before core's own
   * ajax behaviour has bound anything, which is the ordering this library
   * needs and cannot declare, because it is loaded before core's ajax script
   * by design.
   *
   * @type {Drupal~behavior}
   */
  Drupal.behaviors.neoLoaderAjaxProgressOverride = {
    attach: function () {
      initAjaxOverrides();
    }
  };

})(jQuery, this, Drupal, drupalSettings);
