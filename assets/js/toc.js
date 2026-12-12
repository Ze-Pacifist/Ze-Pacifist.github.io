/*
    Table of contents scrollspy.

    Site override of themes/poison/assets/js/toc.js. The theme's version threw
    on every page: pages without a ".post" (home, lists, about) hit
    "post is null", and headings that aren't in the table of contents
    (h1, h4 and below) hit a null link. This version does nothing where there
    is no table of contents and skips headings it has no link for.

    Original Author: Bramus Van Damme
    Link to original: https://www.bram.us/2020/01/10/smooth-scrolling-sticky-scrollspy-navigation/
*/

window.addEventListener('DOMContentLoaded', () => {
    const toc = document.querySelector("nav#TableOfContents");
    const post = document.querySelector(".post");
    if (!toc || !post || !("IntersectionObserver" in window)) {
        return;
    }

    const linkFor = (id) => {
        for (const a of toc.querySelectorAll("li a[href]")) {
            if (decodeURIComponent(a.getAttribute("href")) === "#" + id) {
                return a;
            }
        }
        return null;
    };

    let activeElement = null;
    const observer = new IntersectionObserver(entries => {
        const contents = document.getElementById("contents");
        if (contents) {
            contents.innerHTML = "Contents";
        }
        entries.forEach(entry => {
            if (activeElement) {
                toc.querySelectorAll("li").forEach((node) => {
                    node.classList.add('inactive');
                    node.classList.replace('active', 'inactive');
                });
            }
            if (entry.intersectionRatio > 0) {
                activeElement = entry.target.getAttribute('id');
            }
            if (activeElement) {
                const link = linkFor(activeElement);
                if (link && link.parentElement) {
                    link.parentElement.classList.replace('inactive', 'active');
                }
            }
        });
    });

    post.querySelectorAll("h1[id], h2[id], h3[id], h4[id], h5[id], h6[id]").forEach((section) => {
        if (linkFor(section.id)) {
            observer.observe(section);
        }
    });
});
