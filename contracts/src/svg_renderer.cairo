use crate::types::ShowcaseGrid;

#[starknet::interface]
pub trait IShowcaseSvgRenderer<TContractState> {
    fn render_badge_svg(self: @TContractState, badge_id: u16) -> ByteArray;
    fn render_badge_token_uri(self: @TContractState, badge_id: u16) -> ByteArray;
    fn render_showcase_svg(
        self: @TContractState,
        token_id: u256,
        grid: ShowcaseGrid,
        daily_yield: u64,
        shiny: bool,
    ) -> ByteArray;
    fn render_showcase_token_uri(
        self: @TContractState,
        token_id: u256,
        grid: ShowcaseGrid,
        daily_yield: u64,
        shiny: bool,
    ) -> ByteArray;
}

/// Stateless Pure Cairo onchain SVG & Base64 JSON metadata renderer.
/// Renders recessed 5-pass medallion badges matching `BadgeCard.tsx` and 2x4 Obsidian Reliquary
/// Showcase Trophy boards with orthogonal synergy conduits and Day-40 Shiny gilded frames.
#[starknet::contract]
pub mod ShowcaseSvgRenderer {
    use crate::base64::{encode_base64, u256_to_short_hex, u64_to_decimal};
    use crate::svg_vectors::{
        append_crest_body, append_crest_mask_content, append_crest_recess_rim,
        append_crest_recess_wall, append_crest_washes, get_project_name,
        get_shape_crest_transform, get_shape_etch_transform, get_shape_inner_rim_path,
        get_shape_name, get_shape_outer_path, get_tier_name, get_tier_palette,
    };
    use crate::synergy::get_showcase_slot;
    use crate::types::{
        NUM_BADGE_IDS, ShowcaseGrid, ShowcaseSlot, decode_badge_id, is_wildcard_id,
    };

    #[storage]
    struct Storage {}

    fn append_attr_str(ref out: ByteArray, trait_type: @ByteArray, value: @ByteArray, comma: bool) {
        if comma {
            out.append(@",");
        }
        out.append(@"{\"trait_type\":\"");
        out.append(trait_type);
        out.append(@"\",\"value\":\"");
        out.append(value);
        out.append(@"\"}");
    }

    fn append_attr_num(ref out: ByteArray, trait_type: @ByteArray, value: u64, comma: bool) {
        if comma {
            out.append(@",");
        }
        out.append(@"{\"trait_type\":\"");
        out.append(trait_type);
        out.append(@"\",\"value\":");
        let dec = u64_to_decimal(value);
        out.append(@dec);
        out.append(@"}");
    }

    fn append_sunburst_lines(ref out: ByteArray, color: @ByteArray, opacity: @ByteArray) {
        out.append(@"<path d='M0 -14V-38M7 -12.1L19 -32.9M12.1 -7L32.9 -19M14 0H38M12.1 7L32.9 19M7 12.1L19 32.9M0 14V38M-7 12.1L-19 32.9M-12.1 7L-32.9 19M-14 0H-38M-12.1 -7L-32.9 -19M-7 -12.1L-19 -32.9' fill='none' stroke='");
        out.append(color);
        out.append(@"' stroke-width='0.55' stroke-opacity='");
        out.append(opacity);
        out.append(@"'/>");
    }

    fn append_tick_lines(ref out: ByteArray, color: @ByteArray, opacity: @ByteArray) {
        out.append(@"<path d='M0 -24.5V-28M17.3 -17.3L19.8 -19.8M24.5 0H28M17.3 17.3L19.8 19.8M0 24.5V28M-17.3 17.3L-19.8 19.8M-24.5 0H-28M-17.3 -17.3L-19.8 -19.8' fill='none' stroke='");
        out.append(color);
        out.append(@"' stroke-width='0.7' stroke-opacity='");
        out.append(opacity);
        out.append(@"'/>");
    }

    /// Emits a self-contained pure-SVG 5-pass recessed medallion (zero `<filter>`).
    /// Prefix scopes all `<defs>` IDs so 8 medallions coexist inside one Showcase SVG.
    fn append_badge_medallion(
        ref out: ByteArray, prefix: @ByteArray, tier: u8, project: u8, shape: u8,
    ) {
        let is_wc = project == 16 || shape == 4;
        let outer = get_shape_outer_path(shape);
        let inner = get_shape_inner_rim_path(shape);
        let etch_tf = get_shape_etch_transform(shape);
        let crest_tf = get_shape_crest_transform(shape);
        let pal = get_tier_palette(tier, is_wc);

        let mut cr_id: ByteArray = "";
        cr_id.append(prefix);
        cr_id.append(@"cr");

        // <defs>
        out.append(@"<defs><clipPath id='");
        out.append(prefix);
        out.append(@"c'><path d='");
        out.append(@outer);
        out.append(@"'/></clipPath><clipPath id='");
        out.append(prefix);
        out.append(@"ic'><path d='");
        out.append(@inner);
        out.append(@"'/></clipPath><linearGradient id='");
        out.append(prefix);
        out.append(@"bz' gradientUnits='userSpaceOnUse' x1='12' y1='6' x2='88' y2='94'><stop offset='0%' stop-color='");
        out.append(@pal.bezel_light);
        out.append(@"'/><stop offset='48%' stop-color='");
        out.append(@pal.bezel_mid);
        out.append(@"'/><stop offset='100%' stop-color='");
        out.append(@pal.bezel_dark);
        out.append(@"'/></linearGradient><linearGradient id='");
        out.append(prefix);
        out.append(@"iw' gradientUnits='userSpaceOnUse' x1='15' y1='12' x2='85' y2='88'><stop offset='0%' stop-color='#000' stop-opacity='0.85'/><stop offset='45%' stop-color='");
        out.append(@pal.bezel_dark);
        out.append(@"' stop-opacity='0.55'/><stop offset='100%' stop-color='");
        out.append(@pal.bezel_light);
        out.append(@"' stop-opacity='0.85'/></linearGradient><radialGradient id='");
        out.append(prefix);
        out.append(@"pl' cx='38%' cy='30%' r='72%'><stop offset='0%' stop-color='");
        out.append(@pal.plate_center);
        out.append(@"'/><stop offset='82%' stop-color='");
        out.append(@pal.plate_edge);
        out.append(@"'/><stop offset='100%' stop-color='#050507'/></radialGradient><linearGradient id='");
        out.append(@cr_id);
        out.append(@"' gradientUnits='userSpaceOnUse' x1='28' y1='26' x2='72' y2='74'><stop offset='0%' stop-color='");
        out.append(@pal.crest_bottom);
        out.append(@"'/><stop offset='50%' stop-color='");
        out.append(@pal.crest_mid);
        out.append(@"'/><stop offset='100%' stop-color='");
        out.append(@pal.crest_top);
        out.append(@"'/></linearGradient><mask id='");
        out.append(prefix);
        out.append(@"ms' maskUnits='userSpaceOnUse' x='0' y='0' width='100' height='100' stroke-linecap='round' stroke-linejoin='round'>");
        append_crest_mask_content(ref out, project);
        out.append(@"</mask></defs>");

        // Layer 2: Base plate & radial enamel surface
        out.append(@"<path d='");
        out.append(@outer);
        out.append(@"' fill='#050507'/><path d='");
        out.append(@outer);
        out.append(@"' fill='url(#");
        out.append(prefix);
        out.append(@"pl)'/><g clip-path='url(#");
        out.append(prefix);
        out.append(@"c)'><path d='");
        out.append(@outer);
        out.append(@"' fill='url(#sh)'/>");

        // Layer 3: Tier-scaled etching / filigree
        if pal.has_sunburst || pal.has_etching {
            out.append(@"<g transform='");
            out.append(@etch_tf);
            out.append(@"'>");
            if pal.has_sunburst {
                out.append(@"<circle cx='0' cy='0' r='22' fill='");
                out.append(@pal.bezel_mid);
                out.append(@"' fill-opacity='");
                out.append(@pal.halo_opacity);
                out.append(@"'/>");
                append_sunburst_lines(ref out, @pal.inner_rim, @pal.etching_opacity);
            }
            if pal.has_etching {
                append_tick_lines(ref out, @pal.inner_rim, @pal.etching_tick_opacity);
                out.append(@"<circle cx='0' cy='0' r='24.5' fill='none' stroke='");
                out.append(@pal.inner_rim);
                out.append(@"' stroke-width='0.65' stroke-opacity='");
                out.append(@pal.etching_ring_opacity);
                out.append(@"'/>");
            }
            out.append(@"</g>");
        }
        out.append(@"</g>");

        // Layer 4: 3-layer chamfered metallic bezel + sunken inner seam
        out.append(@"<path d='");
        out.append(@outer);
        out.append(@"' fill='none' stroke='#050507' stroke-width='");
        out.append(@pal.stroke_outer_width);
        out.append(@"' stroke-linejoin='round'/><path d='");
        out.append(@outer);
        out.append(@"' fill='none' stroke='url(#");
        out.append(prefix);
        out.append(@"bz)' stroke-width='");
        out.append(@pal.stroke_bezel_width);
        out.append(@"' stroke-linejoin='round'/><g clip-path='url(#");
        out.append(prefix);
        out.append(@"ic)'><path d='");
        out.append(@inner);
        out.append(@"' transform='translate(1.1,1.3)' fill='none' stroke='#000' stroke-width='2.8' stroke-opacity='0.72' stroke-linejoin='round'/><path d='");
        out.append(@inner);
        out.append(@"' transform='translate(-0.7,-0.8)' fill='none' stroke='");
        out.append(@pal.bezel_light);
        out.append(@"' stroke-width='1.0' stroke-opacity='0.22' stroke-linejoin='round'/></g><path d='");
        out.append(@inner);
        out.append(@"' fill='none' stroke='url(#");
        out.append(prefix);
        out.append(@"iw)' stroke-width='1.25' stroke-linejoin='round'/>");

        // Layer 5: 5-pass recessed ("intruded") die-struck crest
        out.append(@"<g transform='");
        out.append(@crest_tf);
        out.append(@"' stroke-linecap='round' stroke-linejoin='round'>");
        append_crest_recess_wall(ref out, project);
        append_crest_recess_rim(ref out, project, @pal.bezel_light);
        append_crest_washes(ref out, project, @pal.inner_rim);
        append_crest_body(ref out, project, @cr_id);
        out.append(@"<rect x='0' y='0' width='100' height='100' fill='#000' fill-opacity='0.58' mask='url(#");
        out.append(prefix);
        out.append(@"ms)'/></g>");
    }

    fn slot_cx(slot_id: u8) -> u64 {
        let col = (slot_id - 1) % 4;
        if col == 0 {
            148
        } else if col == 1 {
            316
        } else if col == 2 {
            484
        } else {
            652
        }
    }

    fn slot_cy(slot_id: u8) -> u64 {
        if slot_id <= 4 {
            178
        } else {
            338
        }
    }

    fn append_conduit(
        ref out: ByteArray,
        slot_a: ShowcaseSlot,
        slot_b: ShowcaseSlot,
        id_a: u8,
        id_b: u8,
        ref synergy_links: u64,
        ref dual_links: u64,
    ) {
        let x1 = u64_to_decimal(slot_cx(id_a));
        let y1 = u64_to_decimal(slot_cy(id_a));
        let x2 = u64_to_decimal(slot_cx(id_b));
        let y2 = u64_to_decimal(slot_cy(id_b));

        if slot_a.tier == 0 || slot_b.tier == 0 {
            out.append(@"<line x1='");
            out.append(@x1);
            out.append(@"' y1='");
            out.append(@y1);
            out.append(@"' x2='");
            out.append(@x2);
            out.append(@"' y2='");
            out.append(@y2);
            out.append(@"' stroke='#27272a' stroke-width='1.5' stroke-dasharray='4 5'/>");
            return;
        }

        let proj_match = slot_a.project == slot_b.project;
        let shape_match = slot_a.shape == slot_b.shape;
        if !proj_match && !shape_match {
            out.append(@"<line x1='");
            out.append(@x1);
            out.append(@"' y1='");
            out.append(@y1);
            out.append(@"' x2='");
            out.append(@x2);
            out.append(@"' y2='");
            out.append(@y2);
            out.append(@"' stroke='#27272a' stroke-width='1.5'/>");
            return;
        }

        synergy_links += 1;
        let color: ByteArray = if proj_match && shape_match {
            dual_links += 1;
            "#facc15"
        } else if proj_match {
            "#34d399"
        } else {
            "#60a5fa"
        };

        out.append(@"<line x1='");
        out.append(@x1);
        out.append(@"' y1='");
        out.append(@y1);
        out.append(@"' x2='");
        out.append(@x2);
        out.append(@"' y2='");
        out.append(@y2);
        out.append(@"' stroke='");
        out.append(@color);
        out.append(@"' stroke-opacity='0.28' stroke-width='10' stroke-linecap='round'/><line x1='");
        out.append(@x1);
        out.append(@"' y1='");
        out.append(@y1);
        out.append(@"' x2='");
        out.append(@x2);
        out.append(@"' y2='");
        out.append(@y2);
        out.append(@"' stroke='");
        out.append(@color);
        out.append(@"' stroke-width='2.6' stroke-linecap='round'/>");
    }

    fn slot_prefix(slot_id: u8) -> ByteArray {
        let mut p: ByteArray = "s";
        p.append(@u64_to_decimal(slot_id.into()));
        p.append(@"_");
        p
    }

    fn append_showcase_stats(
        grid: ShowcaseGrid,
    ) -> (u64, u64, u64, u64) {
        let mut filled: u64 = 0;
        let mut legendaries: u64 = 0;
        let mut i: u8 = 1;
        while i <= 8 {
            let s = get_showcase_slot(grid, i);
            if s.tier > 0 {
                filled += 1;
                if s.tier == 1 {
                    legendaries += 1;
                }
            }
            i += 1;
        }
        let mut synergies: u64 = 0;
        let mut duals: u64 = 0;
        let pairs: Array<(u8, u8)> = array![
            (1, 2), (2, 3), (3, 4), (5, 6), (6, 7), (7, 8), (1, 5), (2, 6), (3, 7), (4, 8),
        ];
        let mut p: usize = 0;
        while p < pairs.len() {
            let (a, b) = *pairs.at(p);
            let sa = get_showcase_slot(grid, a);
            let sb = get_showcase_slot(grid, b);
            if sa.tier > 0 && sb.tier > 0 {
                let pm = sa.project == sb.project;
                let sm = sa.shape == sb.shape;
                if pm || sm {
                    synergies += 1;
                    if pm && sm {
                        duals += 1;
                    }
                }
            }
            p += 1;
        }
        (filled, synergies, duals, legendaries)
    }

    #[abi(embed_v0)]
    impl ShowcaseSvgRendererImpl of super::IShowcaseSvgRenderer<ContractState> {
        fn render_badge_svg(self: @ContractState, badge_id: u16) -> ByteArray {
            assert(badge_id < NUM_BADGE_IDS, 'Invalid badge id');
            let (tier, project, shape) = decode_badge_id(badge_id);
            let mut out: ByteArray =
                "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><defs><linearGradient id='sh' x1='0%' y1='0%' x2='100%' y2='100%'><stop offset='0%' stop-color='#fff' stop-opacity='0.15'/><stop offset='46%' stop-color='#fff' stop-opacity='0.03'/><stop offset='100%' stop-color='#fff' stop-opacity='0'/></linearGradient></defs>";
            append_badge_medallion(ref out, @"", tier, project, shape);
            out.append(@"</svg>");
            out
        }

        fn render_badge_token_uri(self: @ContractState, badge_id: u16) -> ByteArray {
            assert(badge_id < NUM_BADGE_IDS, 'Invalid badge id');
            let (tier, project, shape) = decode_badge_id(badge_id);
            let is_wc = is_wildcard_id(badge_id);
            let proj_name = get_project_name(project);
            let shape_name = get_shape_name(shape);
            let tier_name = get_tier_name(tier);

            let svg = self.render_badge_svg(badge_id);
            let svg_b64 = encode_base64(@svg);

            let mut uri: ByteArray = "data:application/json;utf8,{\"name\":\"";
            uri.append(@proj_name);
            if !is_wc {
                uri.append(@" ");
                uri.append(@shape_name);
            }
            uri.append(@" (");
            uri.append(@tier_name);
            uri.append(@")\",\"description\":\"Loot Showcase Season 1 onchain badge. 5th anniversary collectible medallion.\",\"image\":\"data:image/svg+xml;base64,");
            uri.append(@svg_b64);
            uri.append(@"\",\"attributes\":[");
            append_attr_str(ref uri, @"Tier", @tier_name, false);
            append_attr_num(ref uri, @"Tier Number", tier.into(), true);
            append_attr_str(ref uri, @"Project", @proj_name, true);
            append_attr_str(ref uri, @"Shape", @shape_name, true);
            let wc_val: ByteArray = if is_wc {
                "Yes"
            } else {
                "No"
            };
            append_attr_str(ref uri, @"Wildcard", @wc_val, true);
            uri.append(@"]}");
            uri
        }

        fn render_showcase_svg(
            self: @ContractState,
            token_id: u256,
            grid: ShowcaseGrid,
            daily_yield: u64,
            shiny: bool,
        ) -> ByteArray {
            let short_id = u256_to_short_hex(token_id);
            let mut out: ByteArray =
                "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 500'>";
            out.append(@"<defs><linearGradient id='sh' x1='0%' y1='0%' x2='100%' y2='100%'><stop offset='0%' stop-color='#fff' stop-opacity='0.15'/><stop offset='46%' stop-color='#fff' stop-opacity='0.03'/><stop offset='100%' stop-color='#fff' stop-opacity='0'/></linearGradient><linearGradient id='bg' x1='0%' y1='0%' x2='100%' y2='100%'><stop offset='0%' stop-color='#09090e'/><stop offset='50%' stop-color='#12121a'/><stop offset='100%' stop-color='#07070a'/></linearGradient><linearGradient id='fr' x1='0%' y1='0%' x2='100%' y2='100%'>");
            if shiny {
                out.append(@"<stop offset='0%' stop-color='#fef9c3'/><stop offset='40%' stop-color='#facc15'/><stop offset='100%' stop-color='#a16207'/>");
            } else {
                out.append(@"<stop offset='0%' stop-color='#c9a96e'/><stop offset='50%' stop-color='#6e5834'/><stop offset='100%' stop-color='#3d311d'/>");
            }
            out.append(@"</linearGradient></defs>");

            // Card plate & beveled border
            out.append(@"<rect x='0' y='0' width='800' height='500' rx='24' fill='url(#bg)'/>");
            out.append(@"<rect x='6' y='6' width='788' height='488' rx='20' fill='none' stroke='url(#fr)' stroke-width='");
            out.append(if shiny { @"3.5" } else { @"2" });
            out.append(@"'/>");
            if shiny {
                out.append(@"<rect x='14' y='14' width='772' height='472' rx='15' fill='none' stroke='#facc15' stroke-opacity='0.35' stroke-width='1'/>");
                // Subtle corner diamond stars
                out.append(@"<path d='M36 26 L38.5 31.5 L44 34 L38.5 36.5 L36 42 L33.5 36.5 L28 34 L33.5 31.5 Z M764 26 L766.5 31.5 L772 34 L766.5 36.5 L764 42 L761.5 36.5 L756 34 L761.5 31.5 Z' fill='#fde047' fill-opacity='0.85'/>");
            }

            // Header plaque
            out.append(@"<text x='56' y='48' fill='#f5f5f0' font-family='Georgia,serif' font-size='22' font-weight='700' letter-spacing='1.5'>LOOT SHOWCASE</text>");
            out.append(@"<text x='56' y='68' fill='#a3a3a3' font-family='system-ui,sans-serif' font-size='11' font-weight='600' letter-spacing='1.8'>5TH ANNIVERSARY &#183; SEASON 1</text>");
            if shiny {
                out.append(@"<rect x='542' y='31' width='68' height='24' rx='12' fill='#422006' stroke='#facc15' stroke-width='1.2'/><text x='576' y='47' text-anchor='middle' fill='#fde047' font-family='system-ui,sans-serif' font-size='10.5' font-weight='800' letter-spacing='1.2'>SHINY</text>");
            }
            out.append(@"<text x='744' y='49' text-anchor='end' fill='");
            out.append(if shiny { @"#fde047" } else { @"#c9a96e" });
            out.append(@"' font-family='monospace' font-size='13' font-weight='700'>");
            out.append(@short_id);
            out.append(@"</text>");

            // Recessed 2x4 board well
            out.append(@"<rect x='36' y='88' width='728' height='340' rx='16' fill='#07070a' stroke='#27272a' stroke-width='1.5'/>");

            // 10 orthogonal synergy conduits drawn behind sockets
            let mut synergy_links: u64 = 0;
            let mut dual_links: u64 = 0;
            let pairs: Array<(u8, u8)> = array![
                (1, 2), (2, 3), (3, 4), (5, 6), (6, 7), (7, 8), (1, 5), (2, 6), (3, 7), (4, 8),
            ];
            let mut p: usize = 0;
            while p < pairs.len() {
                let (a, b) = *pairs.at(p);
                append_conduit(
                    ref out,
                    get_showcase_slot(grid, a),
                    get_showcase_slot(grid, b),
                    a,
                    b,
                    ref synergy_links,
                    ref dual_links,
                );
                p += 1;
            }

            // 8 recessed sockets & inscribed medallions
            let mut filled: u64 = 0;
            let mut i: u8 = 1;
            while i <= 8 {
                let s = get_showcase_slot(grid, i);
                let cx = slot_cx(i);
                let cy = slot_cy(i);
                let sx = u64_to_decimal(cx - 66);
                let sy = u64_to_decimal(cy - 66);
                if s.tier > 0 {
                    filled += 1;
                    out.append(@"<rect x='");
                    out.append(@sx);
                    out.append(@"' y='");
                    out.append(@sy);
                    out.append(@"' width='132' height='132' rx='18' fill='#111118' stroke='#3f3f46' stroke-width='1.2'/>");
                    let tx = u64_to_decimal(cx - 64);
                    let ty = u64_to_decimal(cy - 64);
                    out.append(@"<g transform='translate(");
                    out.append(@tx);
                    out.append(@",");
                    out.append(@ty);
                    out.append(@") scale(1.28)'>");
                    let pref = slot_prefix(i);
                    append_badge_medallion(ref out, @pref, s.tier, s.project, s.shape);
                    out.append(@"</g>");
                } else {
                    out.append(@"<rect x='");
                    out.append(@sx);
                    out.append(@"' y='");
                    out.append(@sy);
                    out.append(@"' width='132' height='132' rx='18' fill='#0c0c12' stroke='#27272a' stroke-width='1.2' stroke-dasharray='5 5'/>");
                    out.append(@"<text x='");
                    out.append(@u64_to_decimal(cx));
                    out.append(@"' y='");
                    out.append(@u64_to_decimal(cy + 5));
                    out.append(@"' text-anchor='middle' fill='#3f3f46' font-family='monospace' font-size='16' font-weight='700'>");
                    out.append(@u64_to_decimal(i.into()));
                    out.append(@"</text>");
                }
                i += 1;
            }

            // Engraved footer plaque
            out.append(@"<rect x='36' y='442' width='728' height='36' rx='10' fill='#0d0d13' stroke='#27272a' stroke-width='1'/>");
            out.append(@"<text x='400' y='465' text-anchor='middle' fill='#e4e4e7' font-family='monospace' font-size='13' font-weight='700' letter-spacing='1.2'>");
            out.append(@u64_to_decimal(filled));
            out.append(@"/8 INSCRIBED  &#183;  ");
            out.append(@u64_to_decimal(daily_yield));
            out.append(@" INK/DAY  &#183;  ");
            out.append(@u64_to_decimal(synergy_links));
            out.append(@" SYNERGIES");
            out.append(@"</text></svg>");
            out
        }

        fn render_showcase_token_uri(
            self: @ContractState,
            token_id: u256,
            grid: ShowcaseGrid,
            daily_yield: u64,
            shiny: bool,
        ) -> ByteArray {
            let short_id = u256_to_short_hex(token_id);
            let svg = self.render_showcase_svg(token_id, grid, daily_yield, shiny);
            let svg_b64 = encode_base64(@svg);
            let (filled, synergies, duals, legendaries) = append_showcase_stats(grid);

            let mut uri: ByteArray = "data:application/json;utf8,{\"name\":\"Loot Showcase ";
            uri.append(@short_id);
            uri.append(@"\",\"description\":\"Loot Showcase Season 1 permanent 2x4 trophy board. Rendered 100% onchain on Starknet.\",\"image\":\"data:image/svg+xml;base64,");
            uri.append(@svg_b64);
            uri.append(@"\",\"attributes\":[");
            append_attr_num(ref uri, @"Daily Yield", daily_yield, false);
            append_attr_num(ref uri, @"Inscribed Badges", filled, true);
            append_attr_num(ref uri, @"Synergy Links", synergies, true);
            append_attr_num(ref uri, @"Dual Synergies", duals, true);
            append_attr_num(ref uri, @"Legendary Badges", legendaries, true);
            let shiny_val: ByteArray = if shiny {
                "Yes"
            } else {
                "No"
            };
            append_attr_str(ref uri, @"Shiny", @shiny_val, true);

            let mut i: u8 = 1;
            while i <= 8 {
                let s = get_showcase_slot(grid, i);
                let mut tname: ByteArray = "Slot ";
                tname.append(@u64_to_decimal(i.into()));
                let val: ByteArray = if s.tier == 0 {
                    "Empty"
                } else {
                    let mut v: ByteArray = "T";
                    v.append(@u64_to_decimal(s.tier.into()));
                    v.append(@" ");
                    v.append(@get_project_name(s.project));
                    v.append(@" ");
                    v.append(@get_shape_name(s.shape));
                    v
                };
                append_attr_str(ref uri, @tname, @val, true);
                i += 1;
            }
            uri.append(@"]}");
            uri
        }
    }
}
