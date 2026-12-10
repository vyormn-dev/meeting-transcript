/**
 * AIWP Apply Elementor Design — Code Snippets compatible (no typed params).
 * Registers /wp-json/aiwp/v1/health and /apply-elementor-design.
 */
if (!defined('AIWP_AE_VERSION')) {
	define('AIWP_AE_VERSION', '1.0.0');
}

if (!function_exists('aiwp_ae_can_edit_pages')) {
	function aiwp_ae_can_edit_pages() {
		return current_user_can('edit_pages');
	}
}

if (!function_exists('aiwp_ae_health')) {
	function aiwp_ae_health() {
		$ready = class_exists('\\Elementor\\Plugin') || defined('ELEMENTOR_VERSION');
		return new WP_REST_Response(
			array(
				'ok'               => true,
				'plugin'           => 'aiwp-apply-elementor',
				'version'          => AIWP_AE_VERSION,
				'elementorReady'   => (bool) $ready,
				'elementorVersion' => defined('ELEMENTOR_VERSION') ? ELEMENTOR_VERSION : null,
				'mode'             => 'elementor-section-html-widgets',
			),
			$ready ? 200 : 503
		);
	}
}

if (!function_exists('aiwp_ae_eid')) {
	function aiwp_ae_eid($seed) {
		return substr(md5('aiwp|' . $seed), 0, 7);
	}
}

if (!function_exists('aiwp_ae_container')) {
	function aiwp_ae_container($id, $platform_id, $children, $settings = array()) {
		$settings = array_merge(
			array(
				'flex_direction'   => 'column',
				'aiwp_platform_id' => $platform_id,
			),
			$settings
		);
		return array(
			'id'       => $id,
			'elType'   => 'container',
			'isInner'  => false,
			'settings' => $settings,
			'elements' => $children,
		);
	}
}

if (!function_exists('aiwp_ae_html_widget')) {
	function aiwp_ae_html_widget($id, $platform_id, $html) {
		return array(
			'id'         => $id,
			'elType'     => 'widget',
			'widgetType' => 'html',
			'settings'   => array(
				'html'             => $html,
				'aiwp_platform_id' => $platform_id,
			),
			'elements'   => array(),
		);
	}
}

if (!function_exists('aiwp_ae_extract_styles')) {
	function aiwp_ae_extract_styles($html) {
		if (!preg_match_all('/<style\\b[^>]*>(.*?)<\\/style>/is', $html, $m)) {
			return '';
		}
		$parts = array();
		foreach ($m[1] as $css) {
			$css = trim((string) $css);
			if ('' !== $css) {
				$parts[] = $css;
			}
		}
		return implode("\n\n", $parts);
	}
}

if (!function_exists('aiwp_ae_extract_body_inner')) {
	function aiwp_ae_extract_body_inner($html) {
		if (preg_match('/<body\\b[^>]*>(.*)<\\/body>/is', $html, $m)) {
			return trim((string) $m[1]);
		}
		$out = preg_replace('/<script\\b[^>]*>.*?<\\/script>/is', '', $html);
		$out = preg_replace('/<style\\b[^>]*>.*?<\\/style>/is', '', (string) $out);
		$out = preg_replace('/<\\/?(?:html|head|meta|link|title)[^>]*>/i', '', (string) $out);
		return trim((string) $out);
	}
}

if (!function_exists('aiwp_ae_section_id_from_html')) {
	function aiwp_ae_section_id_from_html($html, $fallback) {
		if (preg_match('/\\bid=["\\']([^"\\']+)["\\']/i', $html, $m)) {
			$id = sanitize_title((string) $m[1]);
			if ('' !== $id) {
				return $id;
			}
		}
		if (preg_match('/\\bdata-page=["\\']([^"\\']+)["\\']/i', $html, $m2)) {
			$id = sanitize_title((string) $m2[1]);
			if ('' !== $id) {
				return $id;
			}
		}
		return sanitize_title($fallback);
	}
}

if (!function_exists('aiwp_ae_section_label')) {
	function aiwp_ae_section_label($html, $tag, $n) {
		if (preg_match('/<h[1-3][^>]*>(.*?)<\\/h[1-3]>/is', $html, $m)) {
			$text = trim(wp_strip_all_tags((string) $m[1]));
			if ('' !== $text) {
				return wp_html_excerpt($text, 48, '…');
			}
		}
		return ucfirst($tag) . ' ' . $n;
	}
}

if (!function_exists('aiwp_ae_split_sections')) {
	function aiwp_ae_split_sections($html) {
		$body = aiwp_ae_extract_body_inner($html);
		if ('' === $body) {
			return array();
		}
		$chunks = array();
		if (preg_match_all('/<(section|header|footer|nav|main)\\b[^>]*>.*?<\\/\\1>/is', $body, $m)) {
			foreach ($m[0] as $i => $block) {
				$tag = strtolower((string) $m[1][$i]);
				$chunks[] = array(
					'id'    => aiwp_ae_section_id_from_html($block, $tag . '_' . ($i + 1)),
					'label' => aiwp_ae_section_label($block, $tag, $i + 1),
					'html'  => $block,
				);
			}
			if (count($chunks) >= 1) {
				return $chunks;
			}
		}
		if (preg_match_all('/<div\\b[^>]*class="[^"]*\\bpage\\b[^"]*"[^>]*>.*?<\\/div>/is', $body, $m2)) {
			foreach ($m2[0] as $i => $block) {
				$chunks[] = array(
					'id'    => aiwp_ae_section_id_from_html($block, 'page_' . ($i + 1)),
					'label' => aiwp_ae_section_label($block, 'page', $i + 1),
					'html'  => $block,
				);
			}
			if (count($chunks) >= 1) {
				return $chunks;
			}
		}
		if (preg_match_all('/<div\\b[^>]*class="[^"]*\\bsection\\b[^"]*"[^"]*"[^>]*>.*?<\\/div>/is', $body, $m3)) {
			foreach ($m3[0] as $i => $block) {
				$chunks[] = array(
					'id'    => aiwp_ae_section_id_from_html($block, 'section_' . ($i + 1)),
					'label' => aiwp_ae_section_label($block, 'section', $i + 1),
					'html'  => $block,
				);
			}
		}
		return $chunks;
	}
}

if (!function_exists('aiwp_ae_html_to_elementor')) {
	function aiwp_ae_html_to_elementor($html, $title) {
		$css = aiwp_ae_extract_styles($html);
		$chunks = aiwp_ae_split_sections($html);
		$elements = array();
		$meta = array();

		if ('' !== trim($css)) {
			$style_html = '<style id="aiwp-prototype-css">' . "\n" . $css . "\n</style>";
			$elements[] = aiwp_ae_container(
				aiwp_ae_eid('style'),
				'aiwp_style',
				array(aiwp_ae_html_widget(aiwp_ae_eid('style_w'), 'aiwp_style_html', $style_html))
			);
			$meta[] = array('id' => 'aiwp_style', 'label' => 'Prototype CSS', 'kind' => 'style');
		}

		if (empty($chunks)) {
			$body = aiwp_ae_extract_body_inner($html);
			if ('' === trim($body)) {
				$body = '<main><h1>' . esc_html($title) . '</h1><p>Approved design package was empty.</p></main>';
			}
			$chunks = array(
				array('id' => 'section_1', 'label' => 'Full page', 'html' => $body),
			);
		}

		foreach ($chunks as $i => $chunk) {
			$sid = (string) (isset($chunk['id']) ? $chunk['id'] : ('section_' . ($i + 1)));
			$label = (string) (isset($chunk['label']) ? $chunk['label'] : ('Section ' . ($i + 1)));
			$inner = (string) (isset($chunk['html']) ? $chunk['html'] : '');
			$elements[] = aiwp_ae_container(
				aiwp_ae_eid($sid),
				$sid,
				array(aiwp_ae_html_widget(aiwp_ae_eid($sid . '_html'), $sid . '_html', $inner)),
				array('_title' => $label)
			);
			$meta[] = array(
				'id'    => $sid,
				'label' => $label,
				'kind'  => 'section',
				'bytes' => strlen($inner),
			);
		}

		return array('elements' => $elements, 'sections' => $meta);
	}
}

if (!function_exists('aiwp_ae_apply_elementor_meta')) {
	function aiwp_ae_apply_elementor_meta($post_id, $elements) {
		$json = wp_json_encode($elements);
		if (false === $json) {
			return new WP_Error('aiwp_ae_encode', 'Failed to encode Elementor data.');
		}
		update_post_meta($post_id, '_elementor_data', wp_slash($json));
		update_post_meta($post_id, '_elementor_edit_mode', 'builder');
		update_post_meta($post_id, '_elementor_template_type', 'wp-page');
		update_post_meta($post_id, '_elementor_page_settings', array());
		update_post_meta($post_id, '_aiwp_apply_mode', 'elementor-section-html-widgets');
		update_post_meta($post_id, '_aiwp_apply_version', AIWP_AE_VERSION);
		if (defined('ELEMENTOR_VERSION')) {
			update_post_meta($post_id, '_elementor_version', ELEMENTOR_VERSION);
		}
		if (class_exists('\\Elementor\\Plugin')) {
			$documents = \\Elementor\\Plugin::$instance->documents;
			if ($documents && method_exists($documents, 'get')) {
				$document = $documents->get($post_id);
				if ($document && method_exists($document, 'save')) {
					$document->save(array('elements' => $elements));
				}
			}
			if (isset(\\Elementor\\Plugin::$instance->files_manager) && method_exists(\\Elementor\\Plugin::$instance->files_manager, 'clear_cache')) {
				\\Elementor\\Plugin::$instance->files_manager->clear_cache();
			}
		}
		return true;
	}
}

if (!function_exists('aiwp_ae_apply_elementor_design')) {
	function aiwp_ae_apply_elementor_design($request) {
		$body = $request->get_json_params();
		if (!is_array($body)) {
			return new WP_REST_Response(array('ok' => false, 'error' => 'JSON body required.'), 400);
		}
		if (!class_exists('\\Elementor\\Plugin') && !defined('ELEMENTOR_VERSION')) {
			return new WP_REST_Response(
				array(
					'ok'    => false,
					'error' => 'Elementor is not installed or active.',
					'code'  => 'elementor_missing',
				),
				503
			);
		}

		$title = trim((string) (isset($body['title']) ? $body['title'] : ''));
		if ('' === $title || preg_match('/object Object/i', $title)) {
			$title = 'Website Design';
		}
		$html = trim((string) (isset($body['prototypeHtml']) ? $body['prototypeHtml'] : (isset($body['content']) ? $body['content'] : '')));
		if ('' === $html) {
			return new WP_REST_Response(array('ok' => false, 'error' => 'prototypeHtml required.'), 400);
		}

		$status = (string) (isset($body['status']) ? $body['status'] : 'publish');
		if (!in_array($status, array('publish', 'draft', 'private', 'pending'), true)) {
			$status = 'publish';
		}
		$slug = sanitize_title((string) (isset($body['slug']) ? $body['slug'] : ''));
		$page_id = isset($body['pageId']) ? (int) $body['pageId'] : 0;

		if ($page_id <= 0 && '' !== $slug) {
			$existing = get_page_by_path($slug, OBJECT, 'page');
			if ($existing instanceof WP_Post) {
				$page_id = (int) $existing->ID;
			}
		}

		$converted = aiwp_ae_html_to_elementor($html, $title);
		$elements = $converted['elements'];
		$sections = $converted['sections'];

		$postarr = array(
			'post_title'   => $title,
			'post_status'  => $status,
			'post_type'    => 'page',
			'post_content' => '',
		);
		if ('' !== $slug) {
			$postarr['post_name'] = $slug;
		}

		if ($page_id > 0) {
			$postarr['ID'] = $page_id;
			$updated = wp_update_post($postarr, true);
			if (is_wp_error($updated)) {
				return new WP_REST_Response(array('ok' => false, 'error' => $updated->get_error_message()), 500);
			}
			$page_id = (int) $updated;
		} else {
			$created = wp_insert_post($postarr, true);
			if (is_wp_error($created)) {
				return new WP_REST_Response(array('ok' => false, 'error' => $created->get_error_message()), 500);
			}
			$page_id = (int) $created;
		}

		$template = trim((string) (isset($body['template']) ? $body['template'] : ''));
		if ('' !== $template) {
			update_post_meta($page_id, '_wp_page_template', $template);
		}

		$apply = aiwp_ae_apply_elementor_meta($page_id, $elements);
		if (is_wp_error($apply)) {
			return new WP_REST_Response(array('ok' => false, 'error' => $apply->get_error_message()), 500);
		}

		return new WP_REST_Response(
			array(
				'ok'            => true,
				'pageId'        => $page_id,
				'link'          => get_permalink($page_id),
				'editLink'      => get_edit_post_link($page_id, 'raw'),
				'elementorEdit' => admin_url('post.php?post=' . $page_id . '&action=elementor'),
				'mode'          => 'elementor-section-html-widgets',
				'sections'      => $sections,
				'title'         => $title,
			),
			200
		);
	}
}

if (!function_exists('aiwp_ae_register_rest_routes')) {
	function aiwp_ae_register_rest_routes() {
		register_rest_route(
			'aiwp/v1',
			'/health',
			array(
				'methods'             => 'GET',
				'callback'            => 'aiwp_ae_health',
				'permission_callback' => 'aiwp_ae_can_edit_pages',
			)
		);
		register_rest_route(
			'aiwp/v1',
			'/apply-elementor-design',
			array(
				'methods'             => 'POST',
				'callback'            => 'aiwp_ae_apply_elementor_design',
				'permission_callback' => 'aiwp_ae_can_edit_pages',
			)
		);
	}
}

add_action('rest_api_init', 'aiwp_ae_register_rest_routes');
if (did_action('rest_api_init')) {
	aiwp_ae_register_rest_routes();
}
