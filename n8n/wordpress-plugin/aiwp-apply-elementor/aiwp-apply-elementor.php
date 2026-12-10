<?php
/**
 * Plugin Name: AIWP Apply Elementor Design
 * Description: Converts approved prototype HTML into Elementor canvas sections (one HTML widget per section) so "Edit with Elementor" works without replacing the faithful iframe publish fallback.
 * Version: 1.0.0
 * Author: AI Website Production Platform
 * Requires at least: 6.0
 * Requires PHP: 8.0
 * Text Domain: aiwp-apply-elementor
 *
 * @package AIWP_Apply_Elementor
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'AIWP_AE_VERSION', '1.0.0' );
define( 'AIWP_AE_PLUGIN_FILE', __FILE__ );

/**
 * Register REST routes under aiwp/v1 (matches AIwebsite inject-page).
 */
add_action(
	'rest_api_init',
	static function (): void {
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
);

/**
 * @return bool
 */
function aiwp_ae_can_edit_pages(): bool {
	return current_user_can( 'edit_pages' );
}

/**
 * @return WP_REST_Response
 */
function aiwp_ae_health() {
	$elementor_ready = class_exists( '\Elementor\Plugin' ) || defined( 'ELEMENTOR_VERSION' );
	return new WP_REST_Response(
		array(
			'ok'              => true,
			'plugin'          => 'aiwp-apply-elementor',
			'version'         => AIWP_AE_VERSION,
			'elementorReady'  => (bool) $elementor_ready,
			'elementorVersion'=> defined( 'ELEMENTOR_VERSION' ) ? ELEMENTOR_VERSION : null,
			'mode'            => 'elementor-section-html-widgets',
		),
		$elementor_ready ? 200 : 503
	);
}

/**
 * Create / update a WordPress page as an Elementor canvas built from prototype HTML.
 *
 * Body JSON:
 * - title (string, required)
 * - prototypeHtml (string, required)
 * - pageId (int, optional)
 * - slug (string, optional)
 * - status (publish|draft|private|pending, optional, default publish)
 * - template (string, optional)
 *
 * @param WP_REST_Request $request Request.
 * @return WP_REST_Response
 */
function aiwp_ae_apply_elementor_design( WP_REST_Request $request ) {
	$body = $request->get_json_params();
	if ( ! is_array( $body ) ) {
		return new WP_REST_Response( array( 'ok' => false, 'error' => 'JSON body required.' ), 400 );
	}

	if ( ! class_exists( '\Elementor\Plugin' ) && ! defined( 'ELEMENTOR_VERSION' ) ) {
		return new WP_REST_Response(
			array(
				'ok'    => false,
				'error' => 'Elementor is not installed or active. Install Elementor Free, then retry.',
				'code'  => 'elementor_missing',
			),
			503
		);
	}

	$title = trim( (string) ( $body['title'] ?? '' ) );
	if ( '' === $title || preg_match( '/object Object/i', $title ) ) {
		$title = 'Website Design';
	}

	$html = (string) ( $body['prototypeHtml'] ?? $body['content'] ?? '' );
	$html = trim( $html );
	if ( '' === $html ) {
		return new WP_REST_Response( array( 'ok' => false, 'error' => 'prototypeHtml required.' ), 400 );
	}

	$status = (string) ( $body['status'] ?? 'publish' );
	if ( ! in_array( $status, array( 'publish', 'draft', 'private', 'pending' ), true ) ) {
		$status = 'publish';
	}

	$slug = sanitize_title( (string) ( $body['slug'] ?? '' ) );
	$page_id = isset( $body['pageId'] ) ? (int) $body['pageId'] : 0;

	if ( $page_id <= 0 && '' !== $slug ) {
		$existing = get_page_by_path( $slug, OBJECT, 'page' );
		if ( $existing instanceof WP_Post ) {
			$page_id = (int) $existing->ID;
		}
	}

	$converted = aiwp_ae_html_to_elementor( $html, $title );
	$elements  = $converted['elements'];
	$sections  = $converted['sections'];

	$postarr = array(
		'post_title'   => $title,
		'post_status'  => $status,
		'post_type'    => 'page',
		// Keep content empty so Elementor owns the canvas (avoids Classic/iframe conflict).
		'post_content' => '',
	);
	if ( '' !== $slug ) {
		$postarr['post_name'] = $slug;
	}

	if ( $page_id > 0 ) {
		$postarr['ID'] = $page_id;
		$updated       = wp_update_post( $postarr, true );
		if ( is_wp_error( $updated ) ) {
			return new WP_REST_Response(
				array( 'ok' => false, 'error' => $updated->get_error_message() ),
				500
			);
		}
		$page_id = (int) $updated;
	} else {
		$created = wp_insert_post( $postarr, true );
		if ( is_wp_error( $created ) ) {
			return new WP_REST_Response(
				array( 'ok' => false, 'error' => $created->get_error_message() ),
				500
			);
		}
		$page_id = (int) $created;
	}

	$template = trim( (string) ( $body['template'] ?? '' ) );
	if ( '' !== $template ) {
		update_post_meta( $page_id, '_wp_page_template', $template );
	}

	$apply = aiwp_ae_apply_elementor_meta( $page_id, $elements );
	if ( is_wp_error( $apply ) ) {
		return new WP_REST_Response(
			array( 'ok' => false, 'error' => $apply->get_error_message() ),
			500
		);
	}

	$link = get_permalink( $page_id );
	$edit = get_edit_post_link( $page_id, 'raw' );
	$elementor_edit = admin_url( 'post.php?post=' . $page_id . '&action=elementor' );

	return new WP_REST_Response(
		array(
			'ok'            => true,
			'pageId'        => $page_id,
			'link'          => $link,
			'editLink'      => $edit,
			'elementorEdit' => $elementor_edit,
			'mode'          => 'elementor-section-html-widgets',
			'sections'      => $sections,
			'title'         => $title,
		),
		200
	);
}

/**
 * Write Elementor post meta and ask Elementor to save the document when possible.
 *
 * @param int                 $post_id  Post ID.
 * @param array<int,mixed>    $elements Elementor elements tree.
 * @return true|WP_Error
 */
function aiwp_ae_apply_elementor_meta( int $post_id, array $elements ) {
	$json = wp_json_encode( $elements );
	if ( false === $json ) {
		return new WP_Error( 'aiwp_ae_encode', 'Failed to encode Elementor data.' );
	}

	update_post_meta( $post_id, '_elementor_data', wp_slash( $json ) );
	update_post_meta( $post_id, '_elementor_edit_mode', 'builder' );
	update_post_meta( $post_id, '_elementor_template_type', 'wp-page' );
	update_post_meta( $post_id, '_elementor_page_settings', array() );
	update_post_meta( $post_id, '_aiwp_apply_mode', 'elementor-section-html-widgets' );
	update_post_meta( $post_id, '_aiwp_apply_version', AIWP_AE_VERSION );

	if ( defined( 'ELEMENTOR_VERSION' ) ) {
		update_post_meta( $post_id, '_elementor_version', ELEMENTOR_VERSION );
	}

	if ( class_exists( '\Elementor\Plugin' ) ) {
		$documents = \Elementor\Plugin::$instance->documents ?? null;
		if ( $documents && method_exists( $documents, 'get' ) ) {
			$document = $documents->get( $post_id );
			if ( $document && method_exists( $document, 'save' ) ) {
				$document->save( array( 'elements' => $elements ) );
			}
		}
		// Clear CSS cache for this post when available.
		if ( isset( \Elementor\Plugin::$instance->files_manager )
			&& method_exists( \Elementor\Plugin::$instance->files_manager, 'clear_cache' ) ) {
			\Elementor\Plugin::$instance->files_manager->clear_cache();
		}
	}

	return true;
}

/**
 * Convert full prototype HTML document into Elementor containers + HTML widgets.
 *
 * @param string $html  Prototype HTML.
 * @param string $title Page title (fallback).
 * @return array{elements: array<int,array<string,mixed>>, sections: array<int,array<string,mixed>>}
 */
function aiwp_ae_html_to_elementor( string $html, string $title ): array {
	$css      = aiwp_ae_extract_styles( $html );
	$chunks   = aiwp_ae_split_sections( $html );
	$elements = array();
	$meta     = array();

	if ( '' !== trim( $css ) ) {
		$style_id   = aiwp_ae_eid( 'style' );
		$style_html = '<style id="aiwp-prototype-css">' . "\n" . $css . "\n</style>";
		$elements[] = aiwp_ae_container(
			$style_id,
			'aiwp_style',
			array(
				aiwp_ae_html_widget( aiwp_ae_eid( 'style_w' ), 'aiwp_style_html', $style_html ),
			),
			array(
				'flex_direction' => 'column',
			)
		);
		$meta[] = array(
			'id'    => 'aiwp_style',
			'label' => 'Prototype CSS',
			'kind'  => 'style',
		);
	}

	if ( empty( $chunks ) ) {
		$body = aiwp_ae_extract_body_inner( $html );
		if ( '' === trim( $body ) ) {
			$body = '<main><h1>' . esc_html( $title ) . '</h1><p>Approved design package was empty.</p></main>';
		}
		$chunks = array(
			array(
				'id'    => 'section_1',
				'label' => 'Full page',
				'html'  => $body,
			),
		);
	}

	foreach ( $chunks as $i => $chunk ) {
		$sid   = (string) ( $chunk['id'] ?? ( 'section_' . ( $i + 1 ) ) );
		$label = (string) ( $chunk['label'] ?? ( 'Section ' . ( $i + 1 ) ) );
		$inner = (string) ( $chunk['html'] ?? '' );
		$cid   = aiwp_ae_eid( $sid );
		$wid   = aiwp_ae_eid( $sid . '_html' );

		$elements[] = aiwp_ae_container(
			$cid,
			$sid,
			array(
				aiwp_ae_html_widget( $wid, $sid . '_html', $inner ),
			),
			array(
				'flex_direction' => 'column',
				'_title'         => $label,
			)
		);
		$meta[] = array(
			'id'    => $sid,
			'label' => $label,
			'kind'  => 'section',
			'bytes' => strlen( $inner ),
		);
	}

	return array(
		'elements' => $elements,
		'sections' => $meta,
	);
}

/**
 * @param string $seed Seed.
 * @return string
 */
function aiwp_ae_eid( string $seed ): string {
	$hash = substr( md5( 'aiwp|' . $seed ), 0, 7 );
	return $hash;
}

/**
 * @param string               $id         Elementor id.
 * @param string               $platform_id Platform id.
 * @param array<int,mixed>     $children   Child elements.
 * @param array<string,mixed>  $settings   Settings.
 * @return array<string,mixed>
 */
function aiwp_ae_container( string $id, string $platform_id, array $children, array $settings = array() ): array {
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

/**
 * @param string $id          Elementor id.
 * @param string $platform_id Platform id.
 * @param string $html        HTML.
 * @return array<string,mixed>
 */
function aiwp_ae_html_widget( string $id, string $platform_id, string $html ): array {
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

/**
 * @param string $html Full HTML.
 * @return string
 */
function aiwp_ae_extract_styles( string $html ): string {
	if ( ! preg_match_all( '/<style\b[^>]*>(.*?)<\/style>/is', $html, $m ) ) {
		return '';
	}
	$parts = array();
	foreach ( $m[1] as $css ) {
		$css = trim( (string) $css );
		if ( '' !== $css ) {
			$parts[] = $css;
		}
	}
	return implode( "\n\n", $parts );
}

/**
 * @param string $html Full HTML.
 * @return string
 */
function aiwp_ae_extract_body_inner( string $html ): string {
	if ( preg_match( '/<body\b[^>]*>(.*)<\/body>/is', $html, $m ) ) {
		return trim( (string) $m[1] );
	}
	// Strip head/scripts if present.
	$out = preg_replace( '/<script\b[^>]*>.*?<\/script>/is', '', $html );
	$out = preg_replace( '/<style\b[^>]*>.*?<\/style>/is', '', (string) $out );
	$out = preg_replace( '/<\/?(?:html|head|meta|link|title)[^>]*>/i', '', (string) $out );
	return trim( (string) $out );
}

/**
 * Split prototype into top-level landmark / section blocks.
 *
 * @param string $html Full HTML.
 * @return array<int,array{id:string,label:string,html:string}>
 */
function aiwp_ae_split_sections( string $html ): array {
	$body = aiwp_ae_extract_body_inner( $html );
	if ( '' === $body ) {
		return array();
	}

	$chunks = array();

	// Prefer explicit <section>, <header>, <footer>, <nav>, <main> siblings.
	if ( preg_match_all( '/<(section|header|footer|nav|main)\b[^>]*>.*?<\/\1>/is', $body, $m ) ) {
		foreach ( $m[0] as $i => $block ) {
			$tag   = strtolower( (string) $m[1][ $i ] );
			$id    = aiwp_ae_section_id_from_html( $block, $tag . '_' . ( $i + 1 ) );
			$label = aiwp_ae_section_label( $block, $tag, $i + 1 );
			$chunks[] = array(
				'id'    => $id,
				'label' => $label,
				'html'  => $block,
			);
		}
		if ( count( $chunks ) >= 1 ) {
			return $chunks;
		}
	}

	// Multipage preview shells often use .page containers.
	if ( preg_match_all( '/<div\b[^>]*class="[^"]*\bpage\b[^"]*"[^>]*>.*?<\/div>/is', $body, $m2 ) ) {
		foreach ( $m2[0] as $i => $block ) {
			$id = aiwp_ae_section_id_from_html( $block, 'page_' . ( $i + 1 ) );
			$chunks[] = array(
				'id'    => $id,
				'label' => aiwp_ae_section_label( $block, 'page', $i + 1 ),
				'html'  => $block,
			);
		}
		if ( count( $chunks ) >= 1 ) {
			return $chunks;
		}
	}

	// Div.section fallback.
	if ( preg_match_all( '/<div\b[^>]*class="[^"]*\bsection\b[^"]*"[^>]*>.*?<\/div>/is', $body, $m3 ) ) {
		foreach ( $m3[0] as $i => $block ) {
			$id = aiwp_ae_section_id_from_html( $block, 'section_' . ( $i + 1 ) );
			$chunks[] = array(
				'id'    => $id,
				'label' => aiwp_ae_section_label( $block, 'section', $i + 1 ),
				'html'  => $block,
			);
		}
	}

	return $chunks;
}

/**
 * @param string $html Block HTML.
 * @param string $fallback Fallback id.
 * @return string
 */
function aiwp_ae_section_id_from_html( string $html, string $fallback ): string {
	if ( preg_match( '/\bid=["\']([^"\']+)["\']/i', $html, $m ) ) {
		$id = sanitize_title( (string) $m[1] );
		if ( '' !== $id ) {
			return $id;
		}
	}
	if ( preg_match( '/\bdata-page=["\']([^"\']+)["\']/i', $html, $m2 ) ) {
		$id = sanitize_title( (string) $m2[1] );
		if ( '' !== $id ) {
			return $id;
		}
	}
	return sanitize_title( $fallback );
}

/**
 * @param string $html Block HTML.
 * @param string $tag  Tag name.
 * @param int    $n    Index.
 * @return string
 */
function aiwp_ae_section_label( string $html, string $tag, int $n ): string {
	if ( preg_match( '/<h[1-3][^>]*>(.*?)<\/h[1-3]>/is', $html, $m ) ) {
		$text = trim( wp_strip_all_tags( (string) $m[1] ) );
		if ( '' !== $text ) {
			return wp_html_excerpt( $text, 48, '…' );
		}
	}
	return ucfirst( $tag ) . ' ' . $n;
}
